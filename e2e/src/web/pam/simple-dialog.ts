import { expect } from "@wdio/globals";

import { DIALOG } from "../../selectors";

/**
 * Runs `open`, then accepts the confirmation it opens, which may sit on top of another dialog
 * such as an open item. The confirmation is the component library's simple dialog, which carries
 * no test ids; its accept button is its first, the one it focuses on open.
 */
export async function confirmSimpleDialog(driver: WebdriverIO.Browser, open: () => Promise<void>) {
  const before = await driver.$$(DIALOG).length;

  await open();
  await expect(driver.$$(DIALOG)).toBeElementsArrayOfSize(before + 1);
  await driver.$$(DIALOG)[before].$$("button")[0].click();
  await expect(driver.$$(DIALOG)).toBeElementsArrayOfSize(before);
}
