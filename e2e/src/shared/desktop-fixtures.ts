import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import { AccountSecurityPage } from "../browser/account-security";
import { ExtensionHandle, NativeMessaging, useExtension } from "../browser/fixtures";
import { openExtensionVault } from "../browser/vault";
import { Biometrics, useBiometrics } from "../desktop/biometrics";
import { useDesktop } from "../desktop/fixtures";
import { FeatureFlag } from "../feature-flags";
import { CHROME_NATIVE_MESSAGING_HOSTS_DIR } from "../paths";
import { poll } from "../poll";

import { desktopApp, extensionBrowser, logInToDesktop, logInToExtension } from "./clients";

const HOSTS_DIR_NAME = basename(CHROME_NATIVE_MESSAGING_HOSTS_DIR);
const HOST_MANIFEST = resolve(CHROME_NATIVE_MESSAGING_HOSTS_DIR, "com.8bit.bitwarden.json");
const HOST_MANIFEST_TIMEOUT_MS = 60_000;

const FLAGS = [FeatureFlag.SharedUnlock];

/**
 * Desktop writes its host manifest once, into a fixed profile, when the app starts. Each test's
 * Chrome has a profile of its own, so the manifest is copied there before Chrome starts.
 */
async function copyHostManifest(profileDir: string) {
  await poll(async () => existsSync(HOST_MANIFEST), Boolean, {
    timeout: HOST_MANIFEST_TIMEOUT_MS,
    message: "desktop to write its native messaging host manifest",
  });

  cpSync(CHROME_NATIVE_MESSAGING_HOSTS_DIR, join(profileDir, HOSTS_DIR_NAME), { recursive: true });
}

/**
 * Desktop finds a dev extension's id in Chromium's preferences, which Chromium writes lazily.
 * Adds the id to the profile's copy of the host manifest itself; Chromium reads it on every connect.
 */
function allowExtension(popupUrl: string, profileDir: string) {
  // Node's URL has no origin for the chrome-extension scheme.
  const origin = `chrome-extension://${new URL(popupUrl).hostname}/`;

  const path = join(profileDir, HOSTS_DIR_NAME, basename(HOST_MANIFEST));
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  if (!manifest.allowed_origins.includes(origin)) {
    manifest.allowed_origins.push(origin);
    writeFileSync(path, JSON.stringify(manifest, null, 2));
  }
}

export type ExtensionNextToDesktop = {
  extension: ExtensionHandle;
  extensionBrowser: WebdriverIO.Browser;
  desktop: WebdriverIO.Browser;
  biometrics: Biometrics;
};

/**
 * The extension next to the desktop app, with fake desktop biometrics, both logged in and with
 * "Sync unlock with desktop app" on. They talk over native messaging, like an installed pair:
 *
 *   extension ──connectNative──▶ desktop_proxy ──IPC socket (.debug/e2e)──▶ desktop main
 *
 * The app starts with the session and is not restarted between tests, so a spec file holds one
 * test, like the desktop suite. Only the extension's browser restarts for each test.
 */
export function useExtensionNextToDesktop(): ExtensionNextToDesktop {
  const driver = extensionBrowser();
  const desktop = desktopApp();

  let profileDir: string | undefined;
  const extension = useExtension({
    driver,
    nativeMessaging: NativeMessaging.Granted,
    prepareProfile: async (dir) => {
      profileDir = dir;
      await copyHostManifest(dir);
    },
  });
  useDesktop({ driver: desktop });
  const biometrics = useBiometrics(desktop);

  beforeEach(async () => {
    allowExtension(extension.popupUrl, profileDir!);
    await logInToDesktop(desktop, FLAGS);
    await logInToExtension(driver, extension, FLAGS);

    const settings = new AccountSecurityPage(driver);
    await settings.open(extension.popupUrl);
    await settings.enableDesktopSync();
    await openExtensionVault(driver, extension);
  });

  return { extension, extensionBrowser: driver, desktop, biometrics };
}
