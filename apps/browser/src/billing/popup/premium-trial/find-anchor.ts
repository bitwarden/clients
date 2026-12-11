/** How long to wait for an element a coach mark or popover points at to be rendered. */
const ANCHOR_WAIT_MS = 2000;
const ANCHOR_POLL_MS = 100;

/**
 * Finds the element in the popup that a coach mark or popover points at. The element may not be
 * rendered yet, such as the first item of a list that is still loading, so this waits a short
 * while for it.
 *
 * @param cancelled ends the wait early when it returns true, such as when the page is left.
 * @returns the element, or `null` if it did not appear or the wait was canceled.
 */
export async function findAnchor(
  document: Document,
  selector: string,
  cancelled: () => boolean = () => false,
): Promise<HTMLElement | null> {
  for (let waited = 0; waited <= ANCHOR_WAIT_MS && !cancelled(); waited += ANCHOR_POLL_MS) {
    const anchor = document.querySelector<HTMLElement>(selector);
    if (anchor != null) {
      return anchor;
    }
    await new Promise((resolve) => setTimeout(resolve, ANCHOR_POLL_MS));
  }
  return null;
}
