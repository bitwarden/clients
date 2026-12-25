import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer, request } from "node:https";
import type { AddressInfo } from "node:net";

import { DEV_SERVER_CERTIFICATE } from "../paths.ts";

const EXTENSION_SCHEME = "safari-web-extension://";
const DEV_SERVER_HOST = "localhost";

export type CorsProxy = {
  url: string;
  close: () => void;
};

/**
 * Forwards to `target` and allows the extension's origin. The test build has no website
 * permissions, so Safari applies CORS to its requests, and the server does not allow its origin.
 */
export async function startCorsProxy(target: string): Promise<CorsProxy> {
  const certificatePath = process.env.E2E_PROXY_CERT ?? DEV_SERVER_CERTIFICATE;
  if (!existsSync(certificatePath)) {
    throw new Error(`No certificate at ${certificatePath}. See e2e/selenium/README.md.`);
  }

  // One PEM file holds both the key and the certificate.
  const pem = readFileSync(certificatePath);
  const targetUrl = new URL(target);
  const server = createServer({ key: pem, cert: pem }, (incoming, response) =>
    forward(targetUrl, incoming, response),
  );
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  return {
    url: `https://localhost:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

function forward(target: URL, incoming: IncomingMessage, response: ServerResponse): void {
  const cors = corsHeaders(incoming);
  if (incoming.method === "OPTIONS") {
    response.writeHead(204, cors).end();
    return;
  }

  const headers = { ...incoming.headers, host: target.host };
  delete headers.origin;

  const outgoing = request(
    new URL(incoming.url ?? "/", target),
    {
      method: incoming.method,
      headers,
      // Only the local dev server's certificate is self-signed.
      rejectUnauthorized: target.hostname !== DEV_SERVER_HOST,
    },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, { ...answer.headers, ...cors });
      answer.pipe(response);
    },
  );
  outgoing.on("error", () => {
    if (!response.headersSent) {
      response.writeHead(502, cors);
    }
    response.end();
  });
  // Safari can disconnect before the server has answered in full. The open request to the server would
  // then keep the test process running.
  response.on("close", () => outgoing.destroy());
  incoming.pipe(outgoing);
}

function corsHeaders({ headers }: IncomingMessage): Record<string, string> {
  if (!headers.origin?.startsWith(EXTENSION_SCHEME)) {
    return {};
  }

  return {
    "access-control-allow-origin": headers.origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE",
    "access-control-allow-headers": String(headers["access-control-request-headers"] ?? "*"),
  };
}
