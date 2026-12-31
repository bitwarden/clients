# E2e

Playwright end-to-end suites for the web, browser extension and desktop clients, plus a
`shared` suite, which can run tests involving multiple clients at the same time.

Install the browser once:

```
npx playwright install chromium
```

```
npm run test:e2e:web       # webpack dev server + chromium
npm run test:e2e:web:firefox  # the web suite in firefox
npm run test:e2e:web:webkit   # the web suite in webkit
npm run test:e2e:web:edge     # the web suite in the installed microsoft edge
npm run test:e2e:browser   # builds the chrome extension, loads it unpacked
npm run test:e2e:browser:firefox  # builds the firefox extension, loads it as a temporary add-on
npm run test:e2e:desktop   # builds electron main/renderer/preload, launches the app
npm run test:e2e:shared    # web + extension, extension + desktop, e.g. shared unlock
npm run test:e2e:all       # all four, sequentially
```

Failing tests keep a video and a trace (`npx playwright show-trace <trace.zip>`).
Set `E2E_VIDEO=1` to record every test; both land in `e2e/playwright/test-results/<test>/`.

## Credentials

Accounts live in `.debug/credentials.txt` (gitignored), an INI-style file:

```
[local-web]
email=e2e-web@example.com
password=...
server=https://localhost:8080
```

Since these are on-disk credentials, only use test accounts.

`server` is the account's web vault URL, and the self-hosted base URL desktop and
browser log into. A bare host means `https://<host>`.

Every suite defaults to `local-web`, because the web client's API URLs are baked
into its build; desktop and browser point their self-hosted setting at it.
Override with `E2E_ACCOUNT=<section>`.

Multi-account tests sign in a second account from `local-web-2`, on the same server.
Override with `E2E_SECOND_ACCOUNT=<section>`.

The web suite builds and serves the client itself when `server` is the dev server,
`https://localhost:8080`. Any other `server` must be a deployed vault:

```
E2E_ACCOUNT=usdev-e2e npm run test:e2e:web
```

`E2E_EMAIL`, `E2E_PASSWORD` and `E2E_SERVER` take precedence over the file when all
three are set. CI uses them.

## Seeded data

Tests that need their own users, organizations or items create them through the server's
SeederApi (`util/SeederApi` in bitwarden/server) instead of the shared accounts above.
Run it beside the local server:

```
cd util/SeederApi && dotnet run   # http://localhost:5047
```

Tests that seed are skipped, not failed, when no `[seeder]` account is configured, and when
a deployed vault is paired with a local SeederApi. With an account configured, the SeederApi
must be running: every test importing `test` from `src/seeder/fixtures.ts` fails without it,
including ones that seed nothing.

A run ends with the skipped tests listed by reason, which on CI are also warnings on the run's
summary.

It takes a basic-auth account from its `seederSettings:accounts`. Give the suite the same one
in a `[seeder]` section:

```
[seeder]
username=e2e
password=...
url=http://localhost:5047
```

`url` is optional. `E2E_SEEDER_USERNAME` and `E2E_SEEDER_PASSWORD` take precedence over the
file, as a pair, and `E2E_SEEDER_URL` over `url`.

Tests behind a server feature flag, such as the PAM tests, are skipped when the server's
`/api/config` reports the flag off. A test cannot override a server flag the way it overrides a
client flag. See `src/server-feature-flags.ts`.

Every seeded user logs in, and a local Identity rate-limits each IP, to 10 token requests and
60 requests in all a minute. A run of more than a handful of seeded tests trips it, and login
hangs on a 429. Turn IP rate limiting off for localhost: set
`globalSettings:selfHosted` to true, or add `127.0.0.1` and `::1` to
`IpRateLimitOptions:IpWhitelist`, on Identity.

Data a test creates through the client, rather than seeds, is only deleted when the server
tracks it too. Add `"testPlayIdTrackingEnabled": true` to `globalSettings` in the server's
`dev/secrets.json`, rerun `dev/setup_secrets.ps1`, and restart Api and Identity. The SeederApi
enables it on its own.

Import `test` from `src/seeder/fixtures.ts`, which adds a `play` fixture holding the test's
data, and `newPage` for a second user's page:

```ts
const user = await play.scene(
  new SingleUserScene({ email: "user@example.com", password: randomUUID() }),
);
await logInToWebVault(page, seededAccount(user));
```

The server mangles unique values such as emails; `scene.mangle("user@example.com")` returns the
stored one. Everything a play seeds, and with tracking on everything its pages create through
the client, is deleted when the test ends. `E2E_KEEP_SEEDED_DATA=1` keeps it and prints the command that
deletes it; the SeederApi also deletes play data older than a day.

Add a scene or query by subclassing `SceneTemplate` in `src/seeder/scenes/` or
`QueryTemplate` in `src/seeder/queries/`, named after the server's class and typed after its
`Request` and result.

## SSH agent

`tests/desktop/ssh-agent.e2e.ts` drives the desktop SSH agent with OpenSSH's own `ssh`,
`ssh-keygen` and `ssh-add` against a local `sshd`:

```
ssh ──agent socket──▶ desktop SSH agent ──approval dialog──▶ test authorizes
 └──▶ sshd (127.0.0.1, random port) ──forwarded agent──▶ ssh (second hop)
```

The account needs an ED25519, an ECDSA P-256, P-384 and P-521, an RSA and an ML-DSA-44 + Ed25519 SSH key in its
vault; each test uses the first of its type. Tests for a key type the installed OpenSSH lacks are
skipped; ML-DSA-44 + Ed25519 needs OpenSSH 10.6. It needs OpenSSH, server included. `sshd` runs
unprivileged as you, so it only accepts logins as you, and its second hop runs in your login
shell. It is looked up in `/usr/sbin`, Homebrew and `/usr/local/sbin`; `E2E_SSHD` overrides.
The agent's socket is a temp path, never `~/.bitwarden-ssh-agent.sock`.

## Web browsers

The web suite has four Playwright projects, each with its own script:

| Script                 | Project   | Browser                      |
| ---------------------- | --------- | ---------------------------- |
| `test:e2e:web:chrome`  | `chrome`  | Playwright's Chromium        |
| `test:e2e:web:firefox` | `firefox` | Playwright's Firefox         |
| `test:e2e:web:webkit`  | `webkit`  | Playwright's WebKit          |
| `test:e2e:web:edge`    | `edge`    | The installed Microsoft Edge |

`test:e2e:web` runs the `chrome` project.

Install the browsers once:

```
npx playwright install chromium firefox webkit msedge
```

The `webkit` project runs WebKit, the engine of Safari, not the Safari app. Playwright cannot
drive the Safari app.

On macOS, the `msedge` install puts Microsoft Edge in `/Applications` and asks for an
administrator password. On Linux, it needs root access. Microsoft Edge for Linux is available
only for x64, so on an Apple silicon Mac, run a Linux container with `--platform linux/amd64`.

On macOS, Playwright's Firefox stops at start with `Could not find profile folder`. The
`firefox` project therefore launches the copy of Firefox that the browser suite uses (see
[Firefox extension](#firefox-extension)). Other platforms launch Playwright's Firefox.

## Firefox extension

The browser suite has two Playwright projects: `chromium` and `firefox`. `test:e2e:browser`
runs `chromium`, and `test:e2e:browser:firefox` runs `firefox`. Each script first builds the
extension for its browser into `apps/browser/build`.

Install Firefox once:

```
npx playwright install firefox
```

The Firefox protocol of Playwright (Juggler) does not attach to `moz-extension://` pages, so a
test cannot drive the popup. The fixture uses a copy of the Firefox build in
`.debug/e2e/playwright-firefox-patched/`, with this check removed from its `omni.ja`. The patch
needs `zip` and `unzip`. If a Playwright update changes the check, the patch stops with an error.

On macOS, the Firefox build of Playwright stops at start with `Could not find profile folder`.
macOS does not give it access to `~/Library/Application Support/Firefox`, the folder of the
installed Firefox. The copy therefore keeps its app data in
`~/Library/Application Support/PlaywrightFirefox`.

The fixture installs the extension as a temporary add-on through the Firefox remote debugging
protocol. A temporary add-on does not need a signature.

Helpers that reach the extension's background read the manifest of the build to find it: an MV3
build has a service worker, and an MV2 build, such as the Firefox build, has a background page.

## CI

`.github/workflows/test-e2e-usdev.yml` runs every suite against usdev nightly, and on
a PR when it is labeled `ci:km-e2e-tests`. The web suite drives the deployed usdev
vault, so a PR's web changes are not under test; the others build their client from
the PR. The nightly run tests the web suite in Chrome, Firefox, WebKit and Edge, and a PR run in
Chrome only.

## Headless

Browsers run headless in every suite. To watch a run, pass `--headed`:

```
npm run test:e2e:browser -- --headed
```

Electron has no headless mode, so tests that launch the desktop app open its window. On a Linux
CI runner, wrap those suites in a virtual display:

```
xvfb-run -a npm run test:e2e:desktop
xvfb-run -a npm run test:e2e:shared
```
