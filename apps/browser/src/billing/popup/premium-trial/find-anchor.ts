/** How long to wait for the element to be rendered. */
const ANCHOR_WAIT_MS = 2000;
const ANCHOR_POLL_MS = 100;

/**
 * Finds the element matching `selector`, polling for up to {@link ANCHOR_WAIT_MS} in case it has
 * not been rendered yet.
 *
 * @param canceled ends the wait early when it returns true, such as when the page is left.
 * @returns the element, or `null` if it did not appear or the wait was canceled.
 */
export async function findAnchor(
  document: Document,
  selector: string,
  canceled: () => boolean = () => false,
): Promise<HTMLElement | null> {
  for (let waited = 0; waited <= ANCHOR_WAIT_MS && !canceled(); waited += ANCHOR_POLL_MS) {
    const anchor = document.querySelector<HTMLElement>(selector);
    if (anchor != null) {
      return anchor;
    }
    await new Promise((resolve) => setTimeout(resolve, ANCHOR_POLL_MS));
  }
  return null;
}
