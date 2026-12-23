import { Page } from "@playwright/test";

const CONFIG_URL = "**/api/config";

/**
 * Hides the web vault's onboarding prompts. Call it before the page loads the web vault.
 *
 * The web vault under test can be a deployed one, so its build has no `suppressOnboarding` flag,
 * unlike the extension and desktop. This turns on the server setting in the config that the page
 * receives instead. The server keeps its own value.
 */
export async function suppressOnboarding(page: Page): Promise<void> {
  await page.route(CONFIG_URL, async (route): Promise<void> => {
    try {
      const response = await route.fetch();
      const config = await response.json();
      config.settings = { ...config.settings, suppressOnboardingInterstitials: true };
      await route.fulfill({ response, json: config });
    } catch (error) {
      // The web vault refreshes its config in the background, so a request can outlive the test.
      if (!page.isClosed()) {
        throw error;
      }
    }
  });
}
