---
name: writing-end-to-end-tests
description: Write and run WebdriverIO (Mocha) end-to-end tests in `e2e/` for the web vault, browser extension, desktop app and multi-client flows. Use only when already working in `e2e/`, not to start a test suite elsewhere.
---

## Layout

- Tests: `e2e/tests/<web|browser|desktop|shared>/**/*.e2e.ts`. `shared` holds flows spanning clients. All are WebdriverIO with Mocha (`describe`/`it`, `browser` and `expect` from `@wdio/globals`), one config per suite: `e2e/wdio.<suite>.conf.ts`.
- Fixtures are `use*` functions that register Mocha hooks, called inside a `describe`:
  - `useFreshSession()` (`src/web/fixtures.ts`): a signed-out browser per test. Register it before other fixtures that touch the browser.
  - `usePlay()` (`src/seeder/fixtures.ts`): seeded data per test. Register it after `useFreshSession()`.
  - `useExtension()` (`src/browser/fixtures.ts`): fresh browser per test with the extension installed and its popup open on the login page. Chrome or Firefox, by the session's capabilities.
  - `useDesktop()`, `useBiometrics()`, `useSshAgent()` (`src/desktop/`): the app window, fake biometrics, the SSH agent. The app starts once per spec file, so tests in a file share one signed-in state.
  - Shared suite: `extensionBrowser()` and `desktopApp()` (`src/shared/clients.ts`) return the multiremote instances; `useExtensionNextToDesktop()` (`src/shared/desktop-fixtures.ts`) sets both up logged in. One test per spec file there.
- Page helpers: `e2e/src/<client>/*.ts` and `e2e/src/*.ts` (e.g. `LoginPage`, `LockScreen`). They take the driver (`browser` or a multiremote instance) as an argument. Reuse one before writing a new one.
- Client internals (feature flags, lock state, fake biometrics): `automationDriver(driver, "<capability>")` in `e2e/src/automation-driver.ts`, backed by `libs/automation-driver`. Prefer it over poking app state through `browser.execute`.
- Setup (credentials, builds, local server, Firefox, CI): `e2e/README.md`.

## Selectors

- Selector helpers live in `e2e/src/selectors.ts`: `byTestId`, `byAnyTestId`, `testIdSelector`, `xpathLiteral`, and `DIALOG` for the component library's dialogs.
- Prefer a trivial [accessibility selector](https://webdriver.io/docs/selectors#accessibility-name-selector): one that picks out the element on its own, with no name or a name taken from data the test seeded, e.g. `DIALOG` (`[role="dialog"]`) or ``scope.$(`aria/${itemName}`)``. WebdriverIO 9 has the `aria/` accessible-name selector but not v10's `role/` selector, so match a role through its `role` attribute. An `#id` written in the template works too, but not a generated one like `bit-form-field-3`, which changes with render order.
- Fall back to a test id when no trivial accessibility selector works: it needs chaining or nesting, it matches more than one element, or only localized copy tells the elements apart. Add a `data-testid` to the component template in the same change and use `byTestId(scope, "...")`. Name it `<component>-<element>`, e.g. `lock-biometric-unlock-button`.
- For new selectors: no CSS classes, DOM structure or `formcontrolname`. Existing helpers predate this rule; leave them alone unless you are already changing that selector.
- Don't match localized copy: no text or label selectors, including button, checkbox and menu labels. Matching data the test seeded itself, such as a folder name, is fine.
- Reach UI owned by another team (see `.github/CODEOWNERS`) through a trivial accessibility selector, an `#id`, or that team's page helper (e.g. `LoginPage`) if one exists. Don't add test ids to their templates or depend on their DOM structure. If neither works, stop and ask rather than break one of these rules.
- Selectors live in constants at the top of the helper or test, never inline in a test. Page and fragment objects sit in `e2e/src` next to the client they describe.
- Query an element on every look when it may not exist yet: one resolved before it exists never turns up later.

## Writing tests

- Assert with `expect(element)` matchers from `@wdio/globals` (`toBeDisplayed`, `toBeEnabled`, `toHaveUrl`, `toHaveText`), which retry. For values outside the DOM, use `poll` or `waitForUrl` from `e2e/src/poll.ts`. No `pause` to wait for state; wait for the state itself.
- Each test starts from a fresh state: `useFreshSession()` on web, `useExtension()` in the browser suite and for the extension in `shared`. Desktop is the exception (one app per spec file), so don't rely on a signed-out app between tests there.
- Long cross-client flows: `this.timeout(CROSS_CLIENT_TIMEOUT_MS)` inside a `describe(..., function () {...})`, not an arrow function, since Mocha's `this` is needed. Raise it per suite or test instead of the global timeout.
- Chrome-only tests: `skipUnlessChrome(this)` from `e2e/src/capabilities.ts` in a `before(function () {...})`.
- Put repeated steps (open settings, set a PIN) in a page helper, not in the test.
- Specs that need a different app environment (desktop) are registered in `DESKTOP_SPEC_ENV` in `e2e/src/desktop/environment.ts`.

## Run them

Always run the tests you wrote or touched, and report the result. A test not observed passing is not done.

```bash
npm run test:e2e:web
npm run test:e2e:browser:chrome    # builds the extension first
npm run test:e2e:browser:firefox   # builds the extension first; leaves apps/browser/build empty
npm run test:e2e:desktop           # builds desktop first
npm run test:e2e:shared
```

- One spec: `cd e2e && npx wdio run wdio.<web|browser|desktop|shared>.conf.ts --spec <path>`, with `--mochaOpts.grep "<title>"` for one test. Browser: prefix `BROWSERS=chrome` or `BROWSERS=firefox`. Rebuild the client first if its code changed.
- Only the web suite is headless. On Linux without a display, wrap the others: `xvfb-run -a npm run test:e2e:browser:chrome`.
- Bug fix: run the test without the fix too. It must fail there.
- On failure, read the artifacts before changing the test. Web, browser and desktop failing tests keep only a `trace.zip` under `e2e/test-results/` (`npx show-trace <path>`). The shared suite has no trace: a failing test keeps `screenshot.png`, `page.html` and `console.log` in `e2e/test-results/<spec>/<test>/`, prefixed with the instance name (`extension-`, `desktop-`). Failing hooks get no manual capture. Fix the cause, not the timeout.
