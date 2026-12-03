# E2e

End-to-end suites for the web, browser extension and desktop clients, plus a `shared` suite,
which can run tests involving multiple clients at the same time. All of them run on
[WebdriverIO](https://webdriver.io) with Mocha: the web and browser suites drive Chrome (and
Firefox for the extension), the desktop suite drives Electron through `@wdio/electron-service`.

## Setup

Node 24, as in `.nvmrc`, and `npm ci` at the repo root. WebdriverIO and its packages are
pinned to the exact versions `@wdio/electron-service` 10.4.1 requires, so a single copy is
installed. That is WebdriverIO 9: only its `11.0.0-next` prerelease supports WebdriverIO 10.
Renovate updates only `@wdio/electron-service`; in its PR, move the other pins to the versions
it requires (`npm view @wdio/electron-service@<version> dependencies`).

WebdriverIO uses the installed Chrome and Firefox, downloading a browser only if none is found, and
downloads the matching drivers on first use into `WEBDRIVER_CACHE_DIR` or the system temp
directory. Nothing to install by hand.

```
npm run test:e2e:web             # webpack dev server + headless Chrome
npm run test:e2e:browser         # builds the Chrome and Firefox extensions, runs both
npm run test:e2e:browser:chrome  # builds the Chrome extension, installs it over BiDi
npm run test:e2e:browser:firefox # builds the Firefox extension, installs it over BiDi
npm run test:e2e:desktop         # builds the native module and the dev app, launches it
npm run test:e2e:shared          # extension + desktop, and web + extension
npm run test:e2e:all             # web, browser, desktop, shared, sequentially
```

Each script runs `wdio run wdio.<suite>.conf.ts` in `e2e/`. Extra arguments pass through:

```
npm run test:e2e:web -- --spec tests/web/passkey.e2e.ts --mochaOpts.grep "<title>"
```

Client builds are not redone by `wdio` itself; to rerun without rebuilding, run it directly,
e.g. `cd e2e && npx wdio run wdio.browser.conf.ts`.

### Firefox

Firefox runs in the browser suite only. `BROWSERS` picks the browsers (`chrome`, `firefox`,
comma-separated; default both), which is what the `:chrome` and `:firefox` scripts set.

Every extension build lands in `apps/browser/build`, so the Firefox build is moved to
`.debug/e2e/browser-build-firefox` (`npm run stash:firefox-build --workspace @bitwarden/e2e`)
before Chrome builds over it. Running `test:e2e:browser:firefox` leaves `apps/browser/build`
empty: rebuild Chrome (`npm run build:prod:chrome --workspace @bitwarden/browser`) before
running Chrome tests directly. Geckodriver runs with `allowSystemAccess`, without which
recent Firefox refuses to open the extension's popup page.

### Failure artifacts

A failing test, or a failing hook, keeps these in `e2e/test-results/<spec>/<test>-<browser>/`;
a passing one keeps nothing. The shared suite has no browser suffix and prefixes each file with its
instance instead (`extension-screenshot.png`, `desktop-console.log`, ...).

- `screenshot.png`: the window the session is on when the test fails.
- `console.log`: one line per message, `<ISO time> [<level>] <text>`, with level `debug`, `info`,
  `warn` or `error`. It holds every console call, uncaught errors with their stack, and the
  browser's own log entries. Warnings and errors end with the source location.
- `network.log`: one line per request, `<ISO time> <method> <status | FAILED(<error>) | PENDING>
<type> <duration> <url>`, for every request including static assets, non-2xx responses and
  failed loads.

Headers and bodies are never recorded, and query parameter values that look like credentials
(`token`, `code`, `key`, `secret`, `password`, `auth`, `session`, `sig`) are replaced with
`REDACTED`. A session that cannot be captured, for example because its window closed, leaves a
`capture-error.txt`. There is no video.

The hooks are in `src/failure-artifacts.ts` and come from `wdio.base.ts`. Web, browser and shared
read console and network from WebDriver BiDi events (`log.entryAdded`, `network.*`). Firefox's
BiDi does not report console output of extension pages, so the popup's `console.log` can be
empty there. Desktop is classic WebDriver, see below.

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
must be running: every test in a suite that calls `usePlay()` from `src/seeder/fixtures.ts`
fails without it, including ones that seed nothing.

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

Every web test starts signed out: `src/web/fresh-session.hooks.ts`, a Mocha root hook loaded by
`wdio.web.conf.ts`, restarts the browser session before each test. In a `describe`, call `usePlay()` from
`src/seeder/fixtures.ts`. It returns a handle whose `play` holds the test's data, and whose
`newBrowser()` opens a second browser, e.g. for a second user:

```ts
const seeding = usePlay();

it("...", async () => {
  const user = await seeding.play.scene(
    new SingleUserScene({ email: "user@example.com", password: randomUUID() }),
  );
  await logInToWebVault(browser, seededAccount(user));
});
```

The server mangles unique values such as emails; `scene.mangle("user@example.com")` returns the
stored one. Everything a play seeds, and with tracking on everything its browsers create through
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

The account needs an ED25519, an ECDSA and an RSA SSH key in its vault; each test uses the
first of its type. It needs OpenSSH, server included. `sshd` runs unprivileged as you, so it
only accepts logins as you, and its second hop runs in your login shell. It is looked up in
`/usr/sbin`, Homebrew and `/usr/local/sbin`; `E2E_SSHD` overrides. The agent's socket is a
temp path, never `~/.bitwarden-ssh-agent.sock`.

## CI

`.github/workflows/test-e2e-usdev.yml` runs every suite against usdev nightly, and on
a PR when it is labeled `ci:km-e2e-tests`. `web`, `browser-chrome`, `browser-firefox`,
`shared` and `desktop` are separate jobs, run one at a time since they share an account. The web
suite drives the deployed usdev vault, so a PR's web changes are not under test; the others build
their client from the PR. Jobs use the runner's preinstalled Chrome and Firefox. A failed job
uploads `e2e/test-results/`. Failing specs are retried once in CI.

## Headless

Only the web suite is headless. The others open a window:

- Chrome's new headless mode is the only one that loads extensions, and it
  restarts the extension's service worker repeatedly.
- Electron has no headless mode.

On a Linux CI runner, wrap them in a virtual display:

```
xvfb-run -a npm run test:e2e:browser:chrome
xvfb-run -a npm run test:e2e:browser:firefox
xvfb-run -a npm run test:e2e:desktop
xvfb-run -a npm run test:e2e:shared
```

## Desktop

- The service starts one app per spec file, with its data wiped, so the tests of a file
  share one signed-in state. `reloadSession()` cannot restart the app between tests. Keep a
  file to what one signed-in session can do, or split it.
- Locking all reloads the window. The app's renderer crash path is replaced by a plain reload
  (`reloadWithoutCrash` in `src/desktop/lock.ts`), so the crash itself is not exercised.
- Specs that need a different environment, such as fake biometrics or the SSH agent socket,
  are listed in `DESKTOP_SPEC_ENV` in `src/desktop/environment.ts`: the app reads it when it starts.
- The app's data lives in `.debug/e2e/desktop-profile`, away from an installed copy's.
- Spec files run one at a time (`maxInstances: 1`): workers would share the app data, the IPC and
  SSH sockets, and the native messaging manifest folder. The shared suite does the same.
- The desktop session is classic WebDriver, not BiDi: `@wdio/electron-service` turns BiDi off, and
  with it on chromedriver leaves the app's only window at `about:blank`. Its console and network
  are read in the app's main process instead (`src/desktop/renderer-capture.ts`), which attaches
  the DevTools protocol to each window. The capture starts with the session's first hook, so the
  app's own startup loads are missing.

## Shared suite

`wdio.shared.conf.ts` runs one multiremote session per spec file, with two instances: `extension`
(Chrome) and `desktop` (Electron). Every spec gets both, including the web ones, which only use
the extension's Chrome. Specs reach them through `extensionBrowser()` and `desktopApp()` in
`src/shared/clients.ts`.

- `useExtensionNextToDesktop()` (`src/shared/desktop-fixtures.ts`) logs both in and turns on
  "Sync unlock with desktop app". Desktop writes its native messaging host manifest into the
  fixed `.debug/e2e/chrome-profile` folder (Chrome does not run on it); each test copies it into the
  temporary profile its Chrome starts on, and the extension reaches desktop through it.
- The extension's browser starts on a new temporary profile, and restarts on another for each test.
  The app does not, so a spec file holds one test.
- Temporary profiles live in `.debug/e2e/chrome-profiles/<run id>/`, removed when that run completes,
  so overlapping runs leave each other's alone.
- Locks and unlocks reach the other client on the next sync, up to 5 s apart, hence the
  longer timeouts in `src/shared/clients.ts`.
