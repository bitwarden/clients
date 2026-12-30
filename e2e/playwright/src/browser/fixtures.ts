import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  BrowserContext,
  CDPSession,
  Page,
  chromium,
  errors,
  expect,
  test as base,
} from "@playwright/test";

import { pruneVideo, videoDir } from "../artifacts";
import {
  BROWSER_BUILD_DIR,
  CHROME_PROFILE_DIR,
  E2E_STATE_DIR,
  PROXY_CONTROL_SOCKET,
} from "../paths";
import { IS_DEV_SERVER } from "../server";
import { skipOnboardingDialogs } from "../web/onboarding";

import { FIREFOX_EXTENSION_ORIGIN, launchFirefox } from "./firefox/launch";

/**
 * Browser the extension runs in, one Playwright project each. Each needs its own extension
 * build in BROWSER_BUILD_DIR, see the test:e2e:browser scripts.
 */
export const ExtensionBrowser = Object.freeze({
  Chromium: "chromium",
  Firefox: "firefox",
} as const);
export type ExtensionBrowser = (typeof ExtensionBrowser)[keyof typeof ExtensionBrowser];

const contextBrowsers = new WeakMap<BrowserContext, ExtensionBrowser>();

/** The browser of a context the `context` fixture launched. */
export function extensionBrowserOf(context: BrowserContext): ExtensionBrowser {
  const browser = contextBrowsers.get(context);

  if (browser == null) {
    throw new Error("The context was not launched by the browser fixture.");
  }

  return browser;
}

// A copy of the build whose manifest grants nativeMessaging, see `NativeMessaging.Granted`.
const GRANTED_BUILD_DIR = resolve(E2E_STATE_DIR, "browser-build-native-messaging");
const NATIVE_MESSAGING_PERMISSION = "nativeMessaging";
// Where the desktop app's native IPC listens; the proxy Chromium spawns inherits it.
const IPC_SOCKET_DIR = E2E_STATE_DIR;
const EXTENSION_SCHEME = "chrome-extension://";
// The full Chromium build. Playwright's default headless shell cannot load extensions.
const CHROMIUM_CHANNEL = "chromium";
const SERVICE_WORKER_TIMEOUT_MS = 30_000;
const ONBOARDING_TIMEOUT_MS = 60_000;
const ONBOARDING_CLICK_TIMEOUT_MS = 1_000;
const EXTENSIONS_PAGE = "chrome://extensions";
const DEVELOPER_MODE_TOGGLE = "#devMode";
const SKIP_DEFAULT_MANAGER_BUTTON = "#default-password-manager-prompt_button_skip-for-now";
// Replaces the intro carousel when the pm-45335-extension-welcome-page flag is on.
const WELCOME_PAGE_LOG_IN_BUTTON = "#welcome-page_button_log-in";
const INSTALL_WELCOME_TIMEOUT_MS = 30_000;

/**
 * Lock restarts the extension (chrome.runtime.reload), and Chromium turns a reloaded
 * unpacked extension off unless developer mode is on. Chromium rewrites its preferences
 * on start, so flip the toggle like a developer would.
 */
async function enableDeveloperMode(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto(EXTENSIONS_PAGE);

  // Playwright's CSS engine pierces the page's open shadow roots.
  const toggle = page.locator(DEVELOPER_MODE_TOGGLE);
  // A switch with aria-checked in current Chromium; Playwright reads its state as checked.
  if (!(await toggle.isChecked())) {
    await toggle.click();
  }
  await expect(toggle).toBeChecked();

  await page.close();
}

/**
 * Waits for the website tab the extension opens on install (BrowserInitialInstallService), then
 * closes it. The tab opens at an arbitrary time after launch. It takes focus, which fails a
 * WebAuthn call in another tab, and a test that waits for a new page can receive it instead of
 * its own.
 *
 * Call it before the test opens a page: any page besides the browser's initial one is the welcome
 * tab. Its URL depends on the website's response, e.g. an error page when it is unreachable, so it
 * cannot identify the tab.
 */
async function closeInstallWelcomeTab(context: BrowserContext): Promise<void> {
  const welcomeTab = (): Page | undefined => context.pages()[1];

  await expect
    .poll(() => welcomeTab() != null, {
      message: "The extension opens its welcome tab on install",
      timeout: INSTALL_WELCOME_TIMEOUT_MS,
    })
    .toBe(true);
  await welcomeTab()?.close();
}

/** Whether the extension holds the optional nativeMessaging permission it needs to reach desktop. */
export const NativeMessaging = Object.freeze({
  Optional: "optional",
  // Granting asks through a Chromium prompt Playwright cannot answer, so the manifest requires it.
  Granted: "granted",
} as const);
export type NativeMessaging = (typeof NativeMessaging)[keyof typeof NativeMessaging];

/** Copies the build, moving nativeMessaging from optional to required permissions. */
function grantedBuild(): string {
  rmSync(GRANTED_BUILD_DIR, { recursive: true, force: true });
  cpSync(BROWSER_BUILD_DIR, GRANTED_BUILD_DIR, { recursive: true });

  const path = join(GRANTED_BUILD_DIR, "manifest.json");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  manifest.optional_permissions = manifest.optional_permissions.filter(
    (p: string) => p !== NATIVE_MESSAGING_PERMISSION,
  );
  manifest.permissions.push(NATIVE_MESSAGING_PERMISSION);
  writeFileSync(path, JSON.stringify(manifest, null, 2));

  return GRANTED_BUILD_DIR;
}

// The extension places its popouts at the right edge of the browser window. On the default headless
// screen that is off-screen, and Chromium refuses to open them.
const HEADLESS_SCREEN = "{1920x1080}";

let headedUserAgent: string | undefined;

/**
 * The user agent Chromium has with a window. Headless Chromium names itself "HeadlessChrome",
 * which the extension takes for Safari (BrowserPlatformUtilsService). It then asks the Safari app to
 * sleep, in a loop that never pauses when the call fails (VaultTimeoutService), and its service
 * worker stops responding.
 */
async function chromiumUserAgent(): Promise<string> {
  if (headedUserAgent == null) {
    const browser = await chromium.launch({ channel: CHROMIUM_CHANNEL, headless: true });
    try {
      const page = await browser.newPage();
      const userAgent = await page.evaluate(() => navigator.userAgent);
      headedUserAgent = userAgent.replace("HeadlessChrome/", "Chrome/");
    } finally {
      await browser.close();
    }
  }

  return headedUserAgent;
}

/** The switches that make the extension behave in headless Chromium as it does with a window. */
async function headlessArgs(): Promise<string[]> {
  return [
    `--screen-info=${HEADLESS_SCREEN}`,
    // Playwright's `userAgent` option does not change `navigator.userAgent` in the service worker.
    `--user-agent=${await chromiumUserAgent()}`,
  ];
}

async function launchChromium(
  baseURL: string | undefined,
  recordVideoDir: string,
  nativeMessaging: NativeMessaging,
  headless: boolean,
): Promise<BrowserContext> {
  rmSync(CHROME_PROFILE_DIR, { recursive: true, force: true });
  const extensionDir =
    nativeMessaging === NativeMessaging.Granted ? grantedBuild() : BROWSER_BUILD_DIR;

  return chromium.launchPersistentContext(CHROME_PROFILE_DIR, {
    channel: CHROMIUM_CHANNEL,
    headless,
    // The local dev server serves a self-signed certificate.
    ignoreHTTPSErrors: IS_DEV_SERVER,
    // Lets suites that also drive the web vault use relative URLs in this context.
    baseURL,
    recordVideo: { dir: recordVideoDir },
    env: {
      ...process.env,
      BITWARDEN_IPC_SOCKET_DIR: IPC_SOCKET_DIR,
      // Inherited by the native messaging host Chromium spawns. Only the fake host reads it.
      BW_E2E_PROXY_CONTROL: PROXY_CONTROL_SOCKET,
    },
    args: [
      `--load-extension=${extensionDir}`,
      `--disable-extensions-except=${extensionDir}`,
      ...(headless ? await headlessArgs() : []),
    ],
  });
}

/** The id is assigned at load time, and only observable once the worker registers. */
async function extensionId(context: BrowserContext): Promise<string> {
  const worker =
    context.serviceWorkers().find((w) => w.url().startsWith(EXTENSION_SCHEME)) ??
    (await context.waitForEvent("serviceworker", { timeout: SERVICE_WORKER_TIMEOUT_MS }));

  return new URL(worker.url()).hostname;
}

/** The parts of a WebExtension manifest that the fixtures read. */
export type ExtensionManifest = {
  manifest_version: number;
  // MV3 names the toolbar button `action`, MV2 `browser_action`.
  action?: { default_popup?: string };
  browser_action?: { default_popup?: string };
  background?: { service_worker?: string; page?: string; scripts?: string[] };
};

/** The manifest of the extension build in BROWSER_BUILD_DIR. */
export function extensionManifest(): ExtensionManifest {
  return JSON.parse(readFileSync(join(BROWSER_BUILD_DIR, "manifest.json"), "utf8"));
}

function popupPath(): string {
  const { action, browser_action } = extensionManifest();
  const popup = action?.default_popup ?? browser_action?.default_popup;

  if (popup == null) {
    throw new Error("The extension manifest declares no toolbar popup.");
  }

  return popup;
}

/** URL of the extension popup, which Playwright can open as a full page. */
export async function popupUrl(context: BrowserContext): Promise<string> {
  const origin =
    extensionBrowserOf(context) === ExtensionBrowser.Firefox
      ? FIREFOX_EXTENSION_ORIGIN
      : `${EXTENSION_SCHEME}${await extensionId(context)}/`;

  return `${origin}${popupPath()}`;
}

const REOPEN_TIMEOUT_MS = 30_000;
const REOPEN_RETRY_MS = 100;

const SERVICE_WORKER_TARGET = "service_worker";
const SHUTDOWN_POLL_MS = 100;

/** Ids of the extension's running service workers, as the browser reports them over CDP. */
async function workerTargetIds(session: CDPSession): Promise<Set<string>> {
  const { targetInfos } = await session.send("Target.getTargets");
  const workers = targetInfos.filter(
    (target) => target.type === SERVICE_WORKER_TARGET && target.url.startsWith(EXTENSION_SCHEME),
  );

  return new Set(workers.map((target) => target.targetId));
}

/**
 * Notes the running extension instance, which lock shuts down to wipe it from memory
 * (BrowserProcessReloadService). Await it before locking, so the instance is captured before
 * the restart can happen. Await the returned function after locking: it resolves once that
 * instance is gone. The next instance starts lazily, e.g. when the popup opens; extension
 * pages opened earlier die with the old one.
 *
 * Asks the browser which workers still exist instead of waiting for the worker's "close"
 * event: Playwright does not reliably deliver it when the extension reloads on CI.
 */
export async function watchShutdown(context: BrowserContext): Promise<() => Promise<void>> {
  const probe = await context.newPage();

  try {
    const session = await context.newCDPSession(probe);
    const deadline = Date.now() + SERVICE_WORKER_TIMEOUT_MS;

    // The worker may be idle, so it can take a moment to start.
    let running = await workerTargetIds(session);
    while (running.size === 0 && Date.now() < deadline) {
      await probe.waitForTimeout(SHUTDOWN_POLL_MS);
      running = await workerTargetIds(session);
    }

    return async () => {
      try {
        while (Date.now() < deadline) {
          const current = await workerTargetIds(session);
          if (![...running].some((id) => current.has(id))) {
            return;
          }

          await probe.waitForTimeout(SHUTDOWN_POLL_MS);
        }

        throw new Error("The extension never shut down.");
      } finally {
        await probe.close();
      }
    };
  } catch (error) {
    await probe.close();
    throw error;
  }
}

/**
 * {@link watchShutdown} for any browser. It lists the extension's workers over CDP, which only
 * Chromium has; other browsers wait for `popup` to close: the restart closes every extension page.
 */
export async function watchRestart(
  context: BrowserContext,
  popup: Page,
): Promise<() => Promise<void>> {
  if (extensionBrowserOf(context) === ExtensionBrowser.Chromium) {
    return watchShutdown(context);
  }

  const closed: Promise<void> = popup
    .waitForEvent("close", { timeout: SERVICE_WORKER_TIMEOUT_MS })
    .then((): void => {});
  // Observed when the caller awaits it; this only keeps an early timeout from going unhandled.
  closed.catch(() => {});

  return () => closed;
}

/**
 * Opens the popup at `url` in `page` (a new tab by default) once the extension serves it
 * again. Resolve `url` with {@link popupUrl} before locking: the id lookup needs a running
 * extension.
 * Lock restarts the whole extension (BrowserProcessReloadService), and its pages fail to
 * load meanwhile.
 */
export async function reopenPopup(
  context: BrowserContext,
  url: string,
  page?: Page,
): Promise<Page> {
  const tab = page ?? (await context.newPage());
  const deadline = Date.now() + REOPEN_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const loaded = await tab
      .goto(url)
      .then(() => true)
      .catch(() => false);
    if (loaded) {
      return tab;
    }

    await tab.waitForTimeout(REOPEN_RETRY_MS);
  }

  throw new Error("The extension popup never loaded again.");
}

/**
 * A fresh install walks through onboarding — the "make Bitwarden your default password
 * manager" prompt, then the intro carousel or the welcome page — before it offers the login
 * page. Also arms the handlers for the modals that open over the vault after login.
 */
export async function reachLoginPage(page: Page) {
  await skipOnboardingDialogs(page);

  const email = page.getByTestId("login-email-input");
  const skipDefaultPrompt = page.locator(SKIP_DEFAULT_MANAGER_BUTTON);
  // Scoped to the carousel: the login page has a "Log in" button of its own.
  const carouselLogIn = page
    .locator("app-intro-carousel")
    .getByRole("button", { name: "Log in", exact: true });
  const welcomePageLogIn = page.locator(WELCOME_PAGE_LOG_IN_BUTTON);
  const steps = [skipDefaultPrompt, carouselLogIn, welcomePageLogIn];

  const deadline = Date.now() + ONBOARDING_TIMEOUT_MS;

  while (Date.now() < deadline) {
    // Bootstrapping the popup runs state migrations, so each step takes a while to appear.
    await expect(steps.reduce((any, step) => any.or(step), email).first()).toBeVisible({
      timeout: ONBOARDING_TIMEOUT_MS,
    });

    if (await email.isVisible()) {
      return;
    }

    for (const step of steps) {
      if (await step.isVisible()) {
        // The popup can ignore a click on a step it just rendered, so the loop clicks a step until
        // the next one shows. The step can be gone by then, hence the short timeout.
        await step.click({ timeout: ONBOARDING_CLICK_TIMEOUT_MS }).catch((error: unknown): void => {
          if (!(error instanceof errors.TimeoutError)) {
            throw error;
          }
        });
        break;
      }
    }
  }

  throw new Error("The extension popup never reached the login page.");
}

/** `popup` is the extension popup opened as a full page, which is how Playwright can drive it. */
export const test = base.extend<{
  extensionBrowser: ExtensionBrowser;
  nativeMessaging: NativeMessaging;
  context: BrowserContext;
  popup: Page;
}>({
  extensionBrowser: [ExtensionBrowser.Chromium, { option: true }],
  nativeMessaging: [NativeMessaging.Optional, { option: true }],
  context: async ({ baseURL, extensionBrowser, headless, nativeMessaging }, use, testInfo) => {
    // Playwright traces this context itself: it comes from its instrumented `chromium` or `firefox`.
    let context: BrowserContext;
    if (extensionBrowser === ExtensionBrowser.Firefox) {
      if (nativeMessaging === NativeMessaging.Granted) {
        throw new Error("Native messaging is not set up for Firefox.");
      }
      context = await launchFirefox(baseURL, videoDir(testInfo), headless);
    } else {
      context = await launchChromium(baseURL, videoDir(testInfo), nativeMessaging, headless);
      await enableDeveloperMode(context);
    }
    contextBrowsers.set(context, extensionBrowser);
    await closeInstallWelcomeTab(context);

    await use(context);

    await context.close();
    pruneVideo(testInfo);
  },
  popup: async ({ context }, use) => {
    const page = await context.newPage();
    await page.goto(await popupUrl(context));
    await reachLoginPage(page);

    await use(page);
  },
});

export { expect } from "@playwright/test";
