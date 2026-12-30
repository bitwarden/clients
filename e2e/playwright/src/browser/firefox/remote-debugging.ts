/**
 * Installs the extension build into Firefox through Firefox's remote debugging protocol.
 *
 * Chromium loads an unpacked extension from a launch flag (`--load-extension`). Firefox has no
 * such flag. A person loads one in about:debugging → "Load Temporary Add-on"; this file does the
 * same with the protocol's `installTemporaryAddon` request, as Mozilla's `web-ext` tool does.
 * WebDriver BiDi has an install command too, but Firefox allows one BiDi session per browser,
 * and Playwright's `moz-firefox` channel holds it.
 *
 * The protocol is the one Firefox DevTools uses, not the one Playwright drives the browser with
 * (Juggler). Once the extension is installed, the connection closes and Playwright does the rest.
 *
 * Firefox opens the server only when it starts with `--start-debugger-server=<port>`, and accepts
 * a connection without a prompt only with the `devtools.*` prefs that `launchFirefox` sets.
 *
 * Protocol: https://source.firefox.dev/docs/devtools/backend/protocol.html
 */
import { connect, createServer, Socket } from "node:net";

// The server listens on the loopback interface only.
const HOST = "127.0.0.1";
const CONNECT_TIMEOUT_MS = 30_000;
const CONNECT_RETRY_MS = 200;

/**
 * A JSON message. A request names the actor that handles it in `to`; a reply names the actor
 * that sent it in `from`, or carries `error` and `message`.
 */
type Packet = Record<string, unknown>;

/**
 * A free local port for the server. The port is free when this returns, and Firefox binds it
 * a moment later; another process can take it in between.
 */
export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, HOST, resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));

  if (address == null || typeof address === "string") {
    throw new Error("No free port.");
  }
  return address.port;
}

/**
 * The transport of the protocol: one TCP connection that carries each packet as
 * `<byte length>:<json>`.
 *
 * Replies are matched to requests by order. That holds for the requests in this file, which
 * each get exactly one reply. Actors can also send notifications that answer no request, for
 * example `tabListChanged` from the root actor after `listTabs`; requests like that need
 * matching by `from` instead.
 */
class RemoteDebuggingClient {
  // Bytes received but not yet parsed: a packet can arrive in several chunks.
  private buffer = Buffer.alloc(0);
  // Resolvers of the pending requests, oldest first.
  private waiting: ((packet: Packet) => void)[] = [];

  constructor(private socket: Socket) {
    socket.on("data", (data) => this.receive(data));
  }

  /**
   * Connects, retrying until the server accepts connections, so the caller does not depend on
   * when Firefox opens it.
   */
  static async connect(port: number): Promise<RemoteDebuggingClient> {
    const deadline = Date.now() + CONNECT_TIMEOUT_MS;

    for (;;) {
      try {
        const socket = await new Promise<Socket>((resolve, reject) => {
          const s = connect(port, HOST, () => resolve(s));
          s.once("error", reject);
        });
        const client = new RemoteDebuggingClient(socket);
        // The root actor greets every connection before it accepts requests.
        await client.next();
        return client;
      } catch (error) {
        if (Date.now() > deadline) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, CONNECT_RETRY_MS));
      }
    }
  }

  /** Sends `packet` and resolves with its reply, error replies included. */
  request(packet: Packet): Promise<Packet> {
    const reply = this.next();
    const json = JSON.stringify(packet);
    this.socket.write(`${Buffer.byteLength(json)}:${json}`);
    return reply;
  }

  close() {
    this.socket.end();
  }

  private next(): Promise<Packet> {
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  /** Parses every complete packet in the buffer, and keeps a partial one for the next chunk. */
  private receive(data: Buffer) {
    this.buffer = Buffer.concat([this.buffer, data]);

    for (;;) {
      const separator = this.buffer.indexOf(":");
      if (separator < 0) {
        return;
      }
      const length = Number(this.buffer.subarray(0, separator).toString());
      const end = separator + 1 + length;
      if (this.buffer.length < end) {
        return;
      }

      const packet = JSON.parse(this.buffer.subarray(separator + 1, end).toString());
      this.buffer = this.buffer.subarray(end);
      this.waiting.shift()?.(packet);
    }
  }
}

/**
 * Installs the unpacked extension at `path` as a temporary add-on and returns its add-on ID.
 * A temporary add-on needs no signature, which the unsigned dev build relies on, and Firefox
 * removes it when it exits.
 *
 * The root actor is the only one with a fixed name; it gives the name of the add-ons actor,
 * which does the install.
 */
export async function installTemporaryAddon(port: number, path: string): Promise<string> {
  const client = await RemoteDebuggingClient.connect(port);

  try {
    const root = await client.request({ to: "root", type: "getRoot" });
    const result = await client.request({
      to: root.addonsActor,
      type: "installTemporaryAddon",
      addonPath: path,
    });

    if (result.error != null) {
      throw new Error(`Installing ${path} failed: ${result.error}: ${result.message}`);
    }
    return (result.addon as { id: string }).id;
  } finally {
    client.close();
  }
}
