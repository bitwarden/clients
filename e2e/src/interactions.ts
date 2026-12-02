import { expect } from "@wdio/globals";
import type { ChainablePromiseElement } from "webdriverio";

/** A click during a transition is rejected as not interactable, or dropped; wait until it lands. */
export async function clickWhenReady(element: ChainablePromiseElement) {
  await expect(element).toBeClickable();
  await element.click();
}

/** Clicks the checkbox only if it is not in the wanted state, then asserts it is. */
export async function setChecked(checkbox: ChainablePromiseElement, checked: boolean) {
  if ((await checkbox.isSelected()) !== checked) {
    await checkbox.click();
  }
  if (checked) {
    await expect(checkbox).toBeSelected();
  } else {
    await expect(checkbox).not.toBeSelected();
  }
}
