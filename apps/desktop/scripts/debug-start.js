/* eslint-disable @typescript-eslint/no-require-imports */

////
// Same watch + Electron pipeline as start.js, but state is isolated in `.debug`
// so it does not interfere with the host system's bitwarden desktop installation.
//
//   .debug/desktop-profile/           app data (vault, settings, logs)
//   .debug/desktop-profile/secure-storage.json  plaintext secrets, in place of the OS keyring
//   .debug/chrome-profile/            native messaging manifest for the debug browser
//   .debug/.bitwarden-ssh-agent.sock  SSH agent socket
//   .debug/.bitwarden-access.sock     agent access socket (or $BITWARDEN_ACCESS_SOCK)
//   .debug/s.<name>                   IPC sockets
//
// BITWARDEN_ACCESS_BIN points the "Connect an agent" settings at the locally built `bw-access`
// (desktop_native/dist) when it exists, since an unpackaged run has no `bw-access` next to Electron.
////

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const concurrently = require("concurrently").concurrently;
// Absolute path to the Electron binary, so it can be `exec`d directly (see the Elec command).
const electronBinary = require("electron");
const rimraf = require("rimraf");

const args = process.argv.splice(2);

const DEBUG_DIR = path.resolve(__dirname, "../../..", ".debug");

process.env.BITWARDEN_APPDATA_DIR = path.join(DEBUG_DIR, "desktop-profile");
process.env.BITWARDEN_CHROME_PROFILE_DIR = path.join(DEBUG_DIR, "chrome-profile");
process.env.BITWARDEN_SSH_AUTH_SOCK = path.join(DEBUG_DIR, ".bitwarden-ssh-agent.sock");
// A Unix socket path must fit in sun_path (104 bytes on macOS), which a deep checkout or worktree
// can exceed. Set BITWARDEN_ACCESS_SOCK to a shorter path to override.
process.env.BITWARDEN_ACCESS_SOCK ??= path.join(DEBUG_DIR, ".bitwarden-access.sock");
process.env.BITWARDEN_IPC_SOCKET_DIR = DEBUG_DIR;
// Read only by native builds with the `file_secure_storage` feature (see the Main command).
process.env.BITWARDEN_SECURE_STORAGE_FILE = path.join(
  process.env.BITWARDEN_APPDATA_DIR,
  "secure-storage.json",
);

// Same file names after-pack.js packages; left unset (so the app reports "not found") if unbuilt.
const accessBinary = ["", ".exe"]
  .map((ext) =>
    path.resolve(
      __dirname,
      "../desktop_native/dist",
      `bw-access.${process.platform}-${process.arch}${ext}`,
    ),
  )
  .find((candidate) => fs.existsSync(candidate));
if (accessBinary) {
  process.env.BITWARDEN_ACCESS_BIN = accessBinary;
}

process.env.NODE_ENV = "development";

const INSPECT_FLAG = "--inspect=5858";

// `npm run electron` in this checkout runs the very same Electron binary (electron/cli.js just
// spawns `require("electron")`) with the same debug ports, so neither the binary path nor a port
// can tell the two sessions apart. This marker is what killStrayClients matches on. The main
// process only ever scans argv for known flags, so an extra one is inert.
const DEBUG_MARKER = "--bitwarden-debug-run";

const WEBPACK = path.resolve(__dirname, "../../../node_modules/.bin/webpack");

// `exec` replaces the shell with the child, so kill signals reach the child itself instead of a
// wrapper that leaves an orphan behind. cmd.exe has no equivalent, but concurrently reaps the
// whole tree there via `taskkill /F /T`.
const EXEC = process.platform === "win32" ? "" : "exec ";

function watchCommand(configName) {
  return `${EXEC}"${WEBPACK}" --config webpack.config.js --config-name ${configName} --watch`;
}

function killStrayClients() {
  try {
    // Match on the marker, not just the binary: a plain `npm run electron` session runs the
    // same binary against the real app data dir and must be left alone.
    execFileSync("pkill", ["-9", "-f", `${electronBinary}.*${DEBUG_MARKER}`]);
  } catch {
    // pkill exits non-zero when nothing matched, and does not exist on Windows.
  }
}

killStrayClients();
process.on("exit", killStrayClients);

rimraf.sync("build");

const { commands } = concurrently(
  [
    {
      name: "Main",
      command: `npm run build-native -- --features=file_secure_storage && ${watchCommand("main")}`,
      prefixColor: "yellow",
    },
    {
      name: "Prel",
      command: watchCommand("preload"),
      prefixColor: "magenta",
    },
    {
      name: "Rend",
      command: watchCommand("renderer"),
      prefixColor: "cyan",
    },
    {
      name: "Elec",
      command: `npx wait-on ./build/main.js ./build/index.html ./build/app/main.js && ${EXEC}"${electronBinary}" --no-sandbox ${INSPECT_FLAG} --remote-debugging-port=9222 ${DEBUG_MARKER} ${args.join(
        " ",
      )} ./build`,
      prefixColor: "green",
    },
  ],
  {
    prefix: "name",
    outputStream: process.stdout,
    killOthersOn: ["success", "failure"],
    // Electron ignores SIGINT/SIGTERM here (tray + quit handlers keep it alive), which left an
    // orphan client running after Ctrl+C. Nothing in a debug run needs a graceful shutdown.
    killSignal: "SIGKILL",
  },
);

// Ctrl+C: reap the whole pipeline before leaving. Electron ignores the terminal's SIGINT, and the
// watchers only see it when they share the terminal's process group.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    commands.forEach((command) => command.kill("SIGKILL"));
    killStrayClients();
    process.exit(0);
  });
}
