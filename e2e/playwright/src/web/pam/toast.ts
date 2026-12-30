import { expect, Page } from "@playwright/test";

import { exactly } from "./exactly";

/**
 * Waits for a component library toast that reads `message`. Actions that update a list before
 * the server answers show their success toast only once it accepts.
 */
export async function expectToast(page: Page, message: string) {
  await expect(
    page.getByTestId("toast-message").filter({ hasText: exactly(message) }),
  ).toBeVisible();
}
