# Selenium E2e

End-to-end tests in TypeScript that drive browsers with
[Selenium WebDriver](https://www.selenium.dev/documentation/webdriver/). They cover the browsers that
the [Playwright suites](../playwright/README.md) cannot drive.

| Command                   | Client            | Browser |
| ------------------------- | ----------------- | ------- |
| `npm run test:e2e:safari` | Browser extension | Safari  |

Run the commands from the root of the repository. Each command builds its client first.

Accounts come from `.debug/credentials.txt`, or from `E2E_EMAIL`, `E2E_PASSWORD` and `E2E_SERVER`, as
for the [Playwright suites](../playwright/README.md#credentials). For an account on
`https://localhost:8080`, start the server and the web vault first.

A failed test leaves a screenshot in `e2e/selenium/test-results/`.

## Layout

- `tests/<client>/<browser>/**/*.e2e.ts`: The tests. They use Node's test runner (`node:test`).
- `src/page.ts`: `PageDriver`, which waits for elements before it uses them. Selenium does not.
- `src/extension/`: Page helpers for the extension's popup.
- `src/safari/`: Starts Safari with the extension.

Node runs the TypeScript files directly and only removes the types. Imports therefore need the `.ts`
extension, and syntax that generates code, such as enums and parameter properties, does not work.

## Write a test

Put selectors and repeated steps in a page helper that takes a `PageDriver`, and call it from the test:

```ts
await page.type(byTestId("lock-pin-input"), "1234");
await page.clickUntil(CONTINUE_BUTTON, () => page.isVisible(MASTER_PASSWORD_INPUT));
```

Prefer `clickUntil` when a click has a visible effect. It clicks again if the page missed the click.

## Safari extension

These tests need macOS with Safari 26 or later, the first version that loads extensions over WebDriver.
Turn on **Allow remote automation** in Safari, under Settings > Developer.

Do not use the Mac while the tests run. Safari must stay the frontmost app, or it ignores the clicks.

### The test build

The tests use a changed copy of the MV2 build, in `.debug/e2e/safari-build`:

- **Permissions**: The copy has no website access, `tabs`, `webNavigation` or `webRequest`. With them,
  Safari asks the user for access to each website, and WebDriver hangs while the prompt is open.
- **Background hook**: `src/safari/background-hook.js` substitutes the APIs that those permissions
  provide, and keeps the welcome page closed. It also opens the popup in a tab, since WebDriver cannot
  navigate to an extension page.
- **Native messages**: The copy has no Swift app extension to answer them. The background hook answers
  only `sleep`, which the session timeout uses as its timer.

As a result, the tests cannot cover autofill, passkeys on websites, HTTP authentication, biometrics, the
clipboard, or file downloads.

### The proxy

Without website access, Safari applies CORS to the extension's requests. The server does not allow the
extension's origin, so the tests start a local HTTPS proxy that does. Safari must trust its certificate.
The default is `apps/web/dev-server.local.pem`, the certificate of the web vault's dev server. Set
`E2E_PROXY_CERT` to use another PEM file that holds a key and a certificate for `localhost`.
