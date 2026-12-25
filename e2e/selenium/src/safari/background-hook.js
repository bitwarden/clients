// Added to the background page of the Safari test build, before the extension's own scripts.
// See build.ts.

const noEvent = () => ({ addListener() {}, removeListener() {}, hasListener: () => false });
const answer = (value) => (_details, callback) => {
  callback?.(value);
  return Promise.resolve(value);
};

// The background uses these APIs on startup, and the test build lacks the permissions for them.
const substitutes = {
  webNavigation: {
    onBeforeNavigate: noEvent(),
    onCommitted: noEvent(),
    onCompleted: noEvent(),
    getFrame: answer(null),
    getAllFrames: answer([]),
  },
  webRequest: {
    onBeforeRequest: noEvent(),
    onBeforeSendHeaders: noEvent(),
    onCompleted: noEvent(),
    onErrorOccurred: noEvent(),
    onHeadersReceived: noEvent(),
  },
};

const apis = new Set([globalThis.chrome, globalThis.browser]);

function replace(target, name, value) {
  Object.defineProperty(target, name, { value, configurable: true });
  if (target[name] !== value) {
    throw new Error(`Safari does not allow replacing ${name}.`);
  }
}

for (const api of apis) {
  for (const [name, value] of Object.entries(substitutes)) {
    if (api[name] == null) {
      replace(api, name, value);
    }
  }
}

// Keeps the welcome page from opening on install: it would cover the popup, and Safari ignores clicks
// in a hidden tab.
const createTab = browser.tabs.create.bind(browser.tabs);
for (const { tabs } of apis) {
  replace(tabs, "create", (options, callback) => {
    const tab = /^https?:/.test(options.url ?? "") ? Promise.resolve() : createTab(options);
    return tab.then((created) => {
      callback?.(created);
      return created;
    });
  });
}

// Reads through to `target`, except for `overrides`.
function overlay(target, overrides) {
  return new Proxy(
    {},
    {
      has: (_, name) => name in target,
      get(_, name) {
        if (Object.hasOwn(overrides, name)) {
          return overrides[name];
        }
        const value = target[name];
        return typeof value === "function" ? value.bind(target) : value;
      },
    },
  );
}

// Stands in for the "sleep" command of SafariWebExtensionHandler.swift, which the session timeout
// waits for between two checks. The test build has no Swift app extension to answer it.
const SLEEP_MS = 10_000;
const { runtime } = browser;
const sendNativeMessage = (application, message, callback) => {
  if (message?.command === "sleep") {
    setTimeout(() => callback?.(), SLEEP_MS);
    return;
  }
  return runtime.sendNativeMessage(application, message, callback);
};
// Safari 27.2 ignores a replacement of `sendNativeMessage` or `runtime`, but not of `browser`.
replace(
  globalThis,
  "browser",
  overlay(browser, { runtime: overlay(runtime, { sendNativeMessage }) }),
);

// safaridriver cannot navigate to extension pages. This also reopens the popup after a lock, which
// restarts the background page.
const POPUP_DELAY_MS = 1500;
setTimeout(() => createTab({ url: browser.runtime.getURL("popup/index.html") }), POPUP_DELAY_MS);
