import { BrowserContext, Page, test as base } from "@playwright/test";

import { suppressOnboarding } from "./onboarding";

/** Opens a page for the web vault in `context`, without its onboarding prompts. */
export async function newWebVaultPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await suppressOnboarding(page);

  return page;
}

/** Web tests. `page` opens the web vault without onboarding prompts. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await suppressOnboarding(page);
    await use(page);
  },
});

export { expect } from "@playwright/test";
