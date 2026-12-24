import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Builder } from "selenium-webdriver";
import type { WebDriver } from "selenium-webdriver";
import type { Executor } from "selenium-webdriver/http.js";
import { Command } from "selenium-webdriver/lib/command.js";

import { PageDriver } from "../page.ts";
import { RESULTS_DIR } from "../paths.ts";

import { ensureFocus } from "./focus.ts";

const POPUP_PATH = "/popup/index.html";
const POPUP_TIMEOUT_MS = 15_000;

const INSTALL_EXTENSION = "installExtension";

/** The extension in a Safari automation window, driven through safaridriver. */
export class SafariExtension {
  /** The page of the extension's popup. */
  readonly page: PageDriver;
  private readonly driver: WebDriver;

  private constructor(driver: WebDriver) {
    this.driver = driver;
    this.page = new PageDriver(driver, () => ensureFocus(driver));
  }

  /** Starts Safari with the unpacked extension in `buildDir`, on its popup. */
  static async launch(buildDir: string): Promise<SafariExtension> {
    const driver = await new Builder().forBrowser("safari").build();
    const extension = new SafariExtension(driver);

    try {
      // https://github.com/w3c/webextensions/blob/main/specification/webdriver-classic.bs
      const executor = driver.getExecutor() as Executor;
      executor.defineCommand(INSTALL_EXTENSION, "POST", "/session/:sessionId/webextension");
      await driver.execute(
        new Command(INSTALL_EXTENSION).setParameter("type", "path").setParameter("path", buildDir),
      );
      await extension.switchToPopup();
    } catch (error) {
      await driver.quit();
      throw error;
    }

    return extension;
  }

  /** Runs `lock`, and switches to the popup that opens once the extension has restarted. */
  async restartedBy(lock: () => Promise<void>): Promise<void> {
    const openTabs = await this.driver.getAllWindowHandles();
    await lock();
    await this.switchToPopup(openTabs);
  }

  async saveScreenshot(name: string): Promise<void> {
    mkdirSync(RESULTS_DIR, { recursive: true });
    writeFileSync(join(RESULTS_DIR, `${name}.png`), await this.driver.takeScreenshot(), "base64");
  }

  async quit(): Promise<void> {
    await this.driver.quit();
  }

  private async switchToPopup(ignoredTabs: string[] = []): Promise<void> {
    await this.driver.wait(
      () => this.findPopup(ignoredTabs),
      POPUP_TIMEOUT_MS,
      "The extension did not open its popup.",
    );
  }

  private async findPopup(ignoredTabs: string[]): Promise<boolean> {
    for (const tab of await this.driver.getAllWindowHandles()) {
      if (ignoredTabs.includes(tab)) {
        continue;
      }

      await this.driver.switchTo().window(tab);
      if ((await this.driver.getCurrentUrl()).includes(POPUP_PATH)) {
        return true;
      }
    }

    return false;
  }
}
