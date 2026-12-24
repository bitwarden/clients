import { readFileSync } from "node:fs";

import { CREDENTIALS_FILE } from "./paths.ts";

const DEFAULT_ACCOUNT = "local-web";

export type Account = {
  email: string;
  password: string;
  /** Web vault URL, e.g. `https://localhost:8080`. */
  server: string;
};

/** Reads the same variables and credentials file as the Playwright suites, see their README. */
export function account(): Account {
  const { E2E_EMAIL: email, E2E_PASSWORD: password, E2E_SERVER: server } = process.env;

  if (email && password && server) {
    return { email, password, server: vaultUrl(server) };
  }

  if (email || password || server) {
    throw new Error("Set all of E2E_EMAIL, E2E_PASSWORD and E2E_SERVER, or none.");
  }

  return fromFile(process.env.E2E_ACCOUNT ?? DEFAULT_ACCOUNT);
}

function fromFile(name: string): Account {
  const lines = readFileSync(CREDENTIALS_FILE, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim());
  const start = lines.indexOf(`[${name}]`);
  if (start < 0) {
    throw new Error(`No [${name}] section in ${CREDENTIALS_FILE}.`);
  }

  const values = new Map<string, string>();
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("[")) {
      break;
    }

    const separator = line.indexOf("=");
    if (!line.startsWith("#") && separator > 0) {
      values.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
    }
  }

  const [email, password, server] = ["email", "password", "server"].map((key) => values.get(key));
  if (!email || !password || !server) {
    throw new Error(`[${name}] in ${CREDENTIALS_FILE} needs email, password and server.`);
  }

  return { email, password, server: vaultUrl(server) };
}

function vaultUrl(server: string): string {
  return /^https?:\/\//.test(server) ? server : `https://${server}`;
}
