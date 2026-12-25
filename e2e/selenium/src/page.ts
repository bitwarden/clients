import { By } from "selenium-webdriver";
import type { WebDriver, WebElement } from "selenium-webdriver";

const TIMEOUT_MS = 15_000;
const CLICK_EFFECT_MS = 700;

export function byTestId(id: string): By {
  return By.css(`[data-testid="${id}"]`);
}

/**
 * Finds elements and interacts with them once they are ready, which Selenium does not wait for by
 * itself. Page helpers take this instead of a `WebDriver`.
 */
export class PageDriver {
  readonly driver: WebDriver;
  private readonly beforeInput: () => Promise<void>;

  /** @param beforeInput - Runs before each click and key press, for a browser that needs preparation. */
  constructor(driver: WebDriver, beforeInput: () => Promise<void> = async () => {}) {
    this.driver = driver;
    this.beforeInput = beforeInput;
  }

  async isPresent(locator: By): Promise<boolean> {
    return (await this.driver.findElements(locator)).length > 0;
  }

  async isVisible(locator: By): Promise<boolean> {
    return (await this.findVisible(locator)) != null;
  }

  async visible(locator: By): Promise<WebElement> {
    let element: WebElement | undefined;
    await this.driver.wait(
      async () => (element = await this.findVisible(locator)) != null,
      TIMEOUT_MS,
      `Not visible: ${locator}`,
    );

    return element!;
  }

  async type(locator: By, text: string): Promise<void> {
    await this.beforeInput();
    await (await this.visible(locator)).sendKeys(text);
  }

  async click(locator: By): Promise<void> {
    await this.beforeInput();
    await (await this.visible(locator)).click();
  }

  /** Clicks until `done`: a click can get lost while the page is still moving. */
  async clickUntil(locator: By, done: () => Promise<boolean>): Promise<void> {
    await this.driver.wait(
      async () => {
        if (await done()) {
          return true;
        }

        await this.beforeInput();
        const element = await this.findVisible(locator);
        // The element can go away between the lookup and the click.
        await element?.click().catch(() => {});
        await this.driver.sleep(CLICK_EFFECT_MS);
        return done();
      },
      TIMEOUT_MS,
      `Clicking had no effect: ${locator}`,
    );
  }

  /** Hash routing: navigates in place, without reloading the page. */
  async navigate(route: string): Promise<void> {
    await this.driver.executeScript("window.location.hash = arguments[0]", route);
  }

  async waitForUrl(url: RegExp, timeoutMs = TIMEOUT_MS): Promise<void> {
    await this.driver.wait(() => this.isAt(url), timeoutMs, `Did not reach ${url}`);
  }

  async isAt(url: RegExp): Promise<boolean> {
    return url.test(await this.driver.getCurrentUrl());
  }

  private async findVisible(locator: By): Promise<WebElement | undefined> {
    for (const element of await this.driver.findElements(locator)) {
      if (await element.isDisplayed().catch(() => false)) {
        return element;
      }
    }

    return undefined;
  }
}
