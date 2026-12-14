# E2e

Playwright end-to-end suites for the web, browser extension and desktop clients, plus a
`shared` suite, which can run tests involving multiple clients at the same time.

Install the browser once:

```
npx playwright install chromium
```

```
npm run test:e2e:web       # webpack dev server + chromium
npm run test:e2e:browser   # builds the chrome extension, loads it unpacked
npm run test:e2e:browser:firefox  # builds the firefox extension, loads it as a temporary add-on
npm run test:e2e:desktop   # builds electron main/renderer/preload, launches the app
npm run test:e2e:shared    # web + extension, extension + desktop, e.g. shared unlock
npm run test:e2e:all       # all four, sequentially
```

Failing tests keep a video and a trace (`npx playwright show-trace <trace.zip>`).
Set `E2E_VIDEO=1` to record every test; both land in `e2e/test-results/<test>/`.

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

## Performance

`tests/perf` times extension Open and Unlock (master password and PIN) to Vault Render Complete:
a vault row on screen and the search field focused. It measures the real toolbar popup, which
Playwright cannot attach to: an empty extension page opens it with `chrome.action.openPopup()`
and reads it through `chrome.extension.getViews()`. Open time starts at the open request, so it
includes Chrome creating the popup window. Keep the browser window in front: Chrome only opens
the popup in a focused window. It runs apart from the browser suite, once per account:

```
E2E_ACCOUNT=perf-5k npm run test:e2e:perf
```

Seed each account with a server preset, then add it to `.debug/credentials.txt` under the
section `E2E_ACCOUNT` names:

```
bits unstable dev seed individual.perf-5k
```

Each Open scenario reports Web Vitals next to Ready: FCP, LCP with its element, and CLS, plus how
often the popup changed size after Chrome showed it. `readyFrame` is the frame after Ready, so a long
task that holds Ready's paint counts. `listChanges` counts the frames within two seconds of Ready
where the top vault row became another element or moved, which CLS misses when rows are replaced. A warm Open also counts the messages and storage
writes the service worker saw. Unlock reports no LCP: it never resets in a single-page app, so it
stays on the lock screen's heading.

`open-site-*` scenarios open the popup over local copies of login pages in `.debug/e2e/perf/sites/`
(not in the repo), served on a free port. Save a page, strip its scripts and remote files so runs
repeat, and name it `<site>.html`. They report when the popup asked for page details and when the
last frame answered. The scenario is skipped when the folder is empty.

`E2E_CHROME_DEBUG_PORT=<port>` opens a second DevTools connection after the timed runs, for runs that
are never timed:

- a filmstrip of one more run of each scenario, every frame the real popup painted, with the frames
  at FCP, LCP and Ready and a box around the LCP element, in `.debug/e2e/perf/filmstrip/`;
- a trace of 3 more opens and unlocks, reporting how long the popup's main thread was busy until
  Ready, which the long-task observer misses for the SDK's synchronous key derivation. The last
  trace of each scenario, with a CPU profile, is saved in `.debug/e2e/perf/traces/` for the DevTools
  Performance panel.

`E2E_BROWSER_BUILD_DIR` loads another build, and `E2E_PERF_BUILD_LABEL` names it in the results, so
two builds can run in turn in one session.

`E2E_PERF_RUNS` sets the runs per scenario (12 by default). `E2E_PERF_CPU_THROTTLE=4` slows the
popup's CPU 4×, by throttling the main thread it shares with that extension page; Chromium cannot
throttle the service worker, so it runs at full speed. Results land in
`.debug/e2e/perf/<account>-<scenario>-<date>.json`, with every run's raw timings.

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
the PR.

## Headless

Only the web suite and the `firefox` project of the browser suite are headless. The others
open a window:

- Chromium's new headless mode is the only one that loads extensions, and it
  restarts the extension's service worker repeatedly.
- Electron has no headless mode.

On a Linux CI runner, wrap them in a virtual display:

```
xvfb-run -a npm run test:e2e:browser
xvfb-run -a npm run test:e2e:desktop
xvfb-run -a npm run test:e2e:shared
```
