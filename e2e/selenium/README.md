# Selenium E2e

End-to-end tests for the browser extension in Safari. The other clients and browsers are covered by
the [Playwright suites](../playwright/README.md). Playwright cannot drive Safari, so this suite uses
Selenium with Apple's `safaridriver`.

## Run

The suite needs macOS with Safari 26 or later, the first version that loads extensions over WebDriver.

1. Turn on **Allow remote automation** in Safari, under Settings > Developer.
2. Set up the account in `.debug/credentials.txt`, as for the
   [Playwright suites](../playwright/README.md#credentials).
3. For an account on `https://localhost:8080`, start the server and the web vault.
4. Run `npm run test:e2e:safari` from the root of the repository. It builds the extension into
   `apps/browser/build` first.

Do not use the Mac while the suite runs. Safari must stay the frontmost app, or it ignores the clicks.

A failed test leaves a screenshot in `e2e/selenium/test-results/`.

## The test build

The suite tests a changed copy of the MV2 build, in `.debug/e2e/safari-build`:

- **Permissions**: The copy has no website access, `tabs`, `webNavigation` or `webRequest`. With them,
  Safari asks the user for access to each website, and WebDriver hangs while the prompt is open.
- **Background hook**: `src/safari/background-hook.js` substitutes the APIs that those permissions
  provide, and keeps the welcome page closed. It also opens the popup in a tab, since WebDriver cannot
  navigate to an extension page.

As a result, the suite cannot test autofill, passkeys on websites, or HTTP authentication.

## The proxy

Without website access, Safari applies CORS to the extension's requests. The server does not allow the
extension's origin, so the suite starts a local HTTPS proxy that does. Safari must trust its certificate.
The default is `apps/web/dev-server.local.pem`, the certificate of the web vault's dev server. Set
`E2E_PROXY_CERT` to use another PEM file that holds a key and a certificate for `localhost`.
