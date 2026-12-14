/**
 * Records every frame the real toolbar popup paints, so a perf run can show what was on screen at
 * FCP, LCP and Vault Render Complete.
 *
 * Playwright holds Chromium's DevTools pipe and does not expose the popup as a page, so this opens
 * a second DevTools connection on a port (`E2E_CHROME_DEBUG_PORT`) and auto-attaches to new
 * targets. A popup target is held at its start until the screencast runs, so no frame is missed.
 * Holding it delays the popup: a recorded run is for looking at, never for timing.
 *
 * Protocol: https://chromedevtools.github.io/devtools-protocol/tot/Target/#method-setAutoAttach
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { E2E_STATE_DIR } from "../paths";

import { LcpEntry, ProbeResult } from "./performance";

const HOST = "127.0.0.1";
const POPUP_PATH = "/popup/index.html";
const CONNECT_TIMEOUT_MS = 15_000;
const CONNECT_RETRY_MS = 200;
const FILMSTRIP_DIR = join(E2E_STATE_DIR, "perf", "filmstrip");
const JPEG_QUALITY = 85;
// A frame shows a presented mark (FCP, LCP) if it was captured this soon before it.
const FRAME_SLACK_MS = 2;
// A frame-start mark (Ready, Submit) reaches the screen with the next frame at 60 Hz.
const FRAME_MS = 1000 / 60;

/** Port for the second DevTools connection; unset leaves the browser as the suite launches it. */
export const CHROME_DEBUG_PORT = process.env.E2E_CHROME_DEBUG_PORT;

type Message = {
  id?: number;
  method?: string;
  params?: any;
  result?: any;
  error?: { message: string };
  sessionId?: string;
};

/** One painted frame. `at` is wall-clock ms; `width` and `height` are the popup's CSS px. */
export type Frame = { at: number; jpeg: Buffer; width: number; height: number };

/** A minimal flat-session DevTools client over the browser target's WebSocket. */
export class DevToolsConnection {
  private nextId = 1;
  private pending = new Map<number, { resolve: (r: any) => void; reject: (e: Error) => void }>();
  private listeners: ((message: Message) => void)[] = [];

  private constructor(private socket: WebSocket) {
    socket.addEventListener("message", (event) => {
      const message: Message = JSON.parse(String(event.data));
      if (message.id != null) {
        const waiter = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error != null) {
          waiter?.reject(new Error(message.error.message));
        } else {
          waiter?.resolve(message.result);
        }
        return;
      }
      this.listeners.forEach((listener) => listener(message));
    });
  }

  /** Connects to the browser target, retrying until Chromium serves the port. */
  static async connect(port: string): Promise<DevToolsConnection> {
    const deadline = Date.now() + CONNECT_TIMEOUT_MS;
    for (;;) {
      try {
        const response = await fetch(`http://${HOST}:${port}/json/version`);
        const { webSocketDebuggerUrl } = await response.json();
        const socket = new WebSocket(webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          socket.addEventListener("open", resolve, { once: true });
          socket.addEventListener("error", reject, { once: true });
        });
        return new DevToolsConnection(socket);
      } catch (error) {
        if (Date.now() > deadline) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, CONNECT_RETRY_MS));
      }
    }
  }

  send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  on(listener: (message: Message) => void) {
    this.listeners.push(listener);
  }

  close() {
    this.socket.close();
  }
}

/** Records the next toolbar popup that opens after `arm()`, until `stop()`. */
export class PopupScreencast {
  private armed = false;
  private screenHeight: number | undefined;
  private popupSession: string | undefined;
  private frames: Frame[] = [];

  private constructor(private connection: DevToolsConnection) {
    connection.on((message) => void this.handle(message));
  }

  static async connect(port: string): Promise<PopupScreencast> {
    const screencast = new PopupScreencast(await DevToolsConnection.connect(port));
    await screencast.connection.send("Target.setAutoAttach", {
      autoAttach: true,
      waitForDebuggerOnStart: true,
      flatten: true,
    });
    return screencast;
  }

  /**
   * Records the next popup. Every other new target is released at once. `screenHeight` makes the
   * popup see a screen that short, as on a small laptop, before its first script runs.
   */
  arm(screenHeight?: number) {
    this.armed = true;
    this.screenHeight = screenHeight;
    this.popupSession = undefined;
    this.frames = [];
  }

  /** Stops recording and returns the frames, oldest first. */
  async stop(): Promise<Frame[]> {
    this.armed = false;
    const session = this.popupSession;
    this.popupSession = undefined;
    if (session != null) {
      await this.connection.send("Page.stopScreencast", {}, session).catch((): void => undefined);
      await this.connection
        .send("Target.detachFromTarget", { sessionId: session })
        .catch((): void => undefined);
    }
    return this.frames;
  }

  close() {
    this.connection.close();
  }

  private async handle({ method, params, sessionId }: Message) {
    if (method === "Target.attachedToTarget") {
      const { sessionId: attached, targetInfo, waitingForDebugger } = params;
      // Chromium attaches the toolbar popup as type "other" before it has a URL. The suite's own
      // popup tabs are type "page" and start at about:blank, so they never match.
      const isPopup =
        this.armed &&
        this.popupSession == null &&
        waitingForDebugger &&
        (targetInfo.type === "other" ||
          new URL(targetInfo.url || "about:blank").pathname === POPUP_PATH);
      if (isPopup) {
        this.popupSession = attached;
        await this.connection.send("Page.enable", {}, attached);
        if (this.screenHeight != null) {
          // Chromium refuses device-metrics emulation on a popup, so redefine the screen instead.
          await this.connection.send(
            "Page.addScriptToEvaluateOnNewDocument",
            {
              source: `Object.defineProperties(screen, {
                height: { get: () => ${this.screenHeight} },
                availHeight: { get: () => ${this.screenHeight} },
              });`,
            },
            attached,
          );
        }
        await this.connection.send(
          "Page.startScreencast",
          { format: "jpeg", quality: JPEG_QUALITY, everyNthFrame: 1 },
          attached,
        );
      }
      if (waitingForDebugger) {
        await this.connection
          .send("Runtime.runIfWaitingForDebugger", {}, attached)
          .catch((): void => undefined);
      }
      if (!isPopup) {
        await this.connection
          .send("Target.detachFromTarget", { sessionId: attached })
          .catch((): void => undefined);
      }
      return;
    }

    if (method === "Page.screencastFrame" && sessionId === this.popupSession) {
      const { data, metadata, sessionId: frameId } = params;
      this.frames.push({
        at: metadata.timestamp * 1000,
        jpeg: Buffer.from(data, "base64"),
        width: metadata.deviceWidth,
        height: metadata.deviceHeight,
      });
      await this.connection
        .send("Page.screencastFrameAck", { sessionId: frameId }, sessionId)
        .catch((): void => undefined);
    }
  }
}

/**
 * A moment worth a screenshot, in the popup's `performance.now()` time. `presented` marks are
 * paint times, such as FCP and LCP; the others are the start of the frame that will paint them.
 */
export type Mark = { name: string; at: number; presented: boolean; lcp?: LcpEntry };

/** The first frame that shows the state at a mark, or the last frame if none came after it. */
function frameAt(frames: Frame[], timeOrigin: number, mark: Mark): Frame | undefined {
  const wallClock = timeOrigin + mark.at + (mark.presented ? -FRAME_SLACK_MS : FRAME_MS);
  return frames.find((frame) => frame.at >= wallClock) ?? frames.at(-1);
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Writes every frame, the frame at each mark, and an `index.html` filmstrip with the marks and the
 * LCP element's box. Returns the directory.
 */
export function writeFilmstrip(
  name: string,
  probe: ProbeResult,
  frames: Frame[],
  marks: Mark[],
  zero: number,
  facts: string[] = [],
): string {
  const dir = join(FILMSTRIP_DIR, `${name}-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  mkdirSync(join(dir, "frames"), { recursive: true });

  const relative = (frame: Frame) => frame.at - probe.timeOrigin - zero;
  const frameFiles = frames.map((frame, i) => {
    const file = `frames/${String(i).padStart(3, "0")}-${Math.round(relative(frame))}ms.jpg`;
    writeFileSync(join(dir, file), frame.jpeg);
    return file;
  });

  const markCards = marks.map((mark) => {
    const frame = frameAt(frames, probe.timeOrigin, mark);
    if (frame == null) {
      return `<figure><figcaption>${mark.name}: no frame</figcaption></figure>`;
    }
    const file = `${mark.name.toLowerCase().replace(/\W+/g, "-")}.jpg`;
    writeFileSync(join(dir, file), frame.jpeg);
    const box =
      mark.lcp?.rect == null
        ? ""
        : `<div class="box" style="left:${(mark.lcp.rect[0] / frame.width) * 100}%;top:${
            (mark.lcp.rect[1] / frame.height) * 100
          }%;width:${(mark.lcp.rect[2] / frame.width) * 100}%;height:${
            (mark.lcp.rect[3] / frame.height) * 100
          }%"></div>`;
    const element =
      mark.lcp?.element == null ? "" : `<br><code>${escapeHtml(mark.lcp.element)}</code>`;
    return `<figure><div class="shot"><img src="${file}">${box}</div><figcaption><b>${
      mark.name
    }</b> ${Math.round(mark.at - zero)} ms${element}</figcaption></figure>`;
  });

  const strip = frames.map(
    (frame, i) =>
      `<figure class="thumb"><img src="${frameFiles[i]}"><figcaption>${Math.round(
        relative(frame),
      )} ms</figcaption></figure>`,
  );

  writeFileSync(
    join(dir, "index.html"),
    `<!doctype html><meta charset="utf-8"><title>${escapeHtml(name)}</title>
<style>
body{font:14px system-ui;margin:16px;background:#f3f4f6}
h1{font-size:18px}.row{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start}
figure{margin:0;background:#fff;padding:6px;border-radius:6px}
.shot{position:relative;width:240px}.shot img{width:100%;display:block}
.box{position:absolute;outline:3px solid #e11d48;background:rgba(225,29,72,.12)}
.thumb img{width:120px;display:block}figcaption{font-size:12px;margin-top:4px;max-width:240px}
code{font-size:11px;word-break:break-all}
</style>
<h1>${escapeHtml(name)}</h1>
<p>Times are from ${zero === 0 ? "the popup document start" : "the submit"}. Chrome took ${Math.round(
      -probe.openAt,
    )} ms to create the window before the document started. The red box is the LCP element.</p>
<p>${facts.map(escapeHtml).join(" · ")}</p>
<div class="row">${markCards.join("")}</div>
<h2>Every frame (${frames.length})</h2>
<div class="row">${strip.join("")}</div>`,
  );

  return dir;
}
