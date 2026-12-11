const FOCUSABLE_SELECTOR = [
  "input:not([type='hidden']):not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "button:not([disabled])",
  "a[href]",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

/** How long the revealed row stays highlighted before it starts fading out. */
export const SETTINGS_ROW_HIGHLIGHT_MS = 1500;
/** Matches `tw-duration-700` below; the transition classes are removed once the fade has finished. */
export const SETTINGS_ROW_HIGHLIGHT_FADE_MS = 700;

/** Soft background shown on the revealed row. Rounded so it follows the card's corners. */
const HIGHLIGHT_CLASSES = [
  "tw-bg-bg-brand-softer",
  "first:tw-rounded-t-xl",
  "last:tw-rounded-b-xl",
];
/** Fades the highlight in and out; reduced-motion users get a static highlight that simply clears. */
const FADE_CLASSES = [
  "tw-transition-colors",
  "tw-duration-700",
  "motion-reduce:tw-transition-none",
];

/** `focusVisible` is in the HTML spec and Chromium's FocusOptions but not yet in TypeScript's DOM lib. */
type RevealFocusOptions = FocusOptions & { focusVisible?: boolean };

let activeHighlight: { row: HTMLElement; timer: ReturnType<typeof setTimeout> } | undefined;

/**
 * Removes the current row highlight, if any, and cancels its timers. Call it when the settings
 * view is destroyed so no timer outlives it.
 */
export function clearSettingsRowHighlight(): void {
  if (!activeHighlight) {
    return;
  }
  clearTimeout(activeHighlight.timer);
  activeHighlight.row.classList.remove(...HIGHLIGHT_CLASSES, ...FADE_CLASSES);
  activeHighlight = undefined;
}

function highlightRow(row: HTMLElement): void {
  clearSettingsRowHighlight();
  row.classList.add(...FADE_CLASSES, ...HIGHLIGHT_CLASSES);

  const highlight = {
    row,
    timer: setTimeout(() => {
      // Removing only the background lets the transition fade it out.
      row.classList.remove("tw-bg-bg-brand-softer");
      highlight.timer = setTimeout(() => {
        row.classList.remove(...HIGHLIGHT_CLASSES, ...FADE_CLASSES);
        if (activeHighlight === highlight) {
          activeHighlight = undefined;
        }
      }, SETTINGS_ROW_HIGHLIGHT_FADE_MS);
    }, SETTINGS_ROW_HIGHLIGHT_MS),
  };
  activeHighlight = highlight;
}

/**
 * Scrolls the setting row with id `rowId` into view, briefly highlights it and moves focus to its
 * first focusable control, or to the row itself (without an outline) when it has none. Call it
 * after the row's page is no longer `[hidden]` (e.g. from `afterNextRender`), since hidden
 * elements cannot take focus.
 *
 * Pass `focusVisible: true` for keyboard reveals, so the control keeps its focus ring.
 *
 * @returns `false` when no element with `rowId` exists, so the caller can fall back to focusing
 * the page heading.
 */
export function revealSettingsRow(rowId: string, focusVisible = false): boolean {
  const row = document.getElementById(rowId);
  if (!row) {
    return false;
  }

  row.scrollIntoView?.({ block: "center" });
  highlightRow(row);

  const control = row.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
  if (control) {
    const controlFocusOptions: RevealFocusOptions = { preventScroll: true, focusVisible };
    control.focus(controlFocusOptions);
    return true;
  }

  // The row is a plain container: never show the browser's default outline on it.
  // Undone on blur, so later clicks on the row do not focus it.
  const addTabindex = !row.hasAttribute("tabindex");
  if (addTabindex) {
    row.setAttribute("tabindex", "-1");
  }
  row.classList.add("tw-outline-none");
  row.addEventListener(
    "blur",
    () => {
      if (addTabindex) {
        row.removeAttribute("tabindex");
      }
      row.classList.remove("tw-outline-none");
    },
    { once: true },
  );
  const rowFocusOptions: RevealFocusOptions = { preventScroll: true, focusVisible: false };
  row.focus(rowFocusOptions);
  return true;
}

/** How long to wait for a revealed row to appear, e.g. while its page loads its settings. */
export const SETTINGS_ROW_WAIT_MS = 1000;

/**
 * Resolves with the element with id `id` once it is in the document, or with `null` after
 * `timeoutMs`.
 */
export function waitForElement(id: string, timeoutMs: number): Promise<HTMLElement | null> {
  const existing = document.getElementById(id);
  if (existing) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    const finish = (element: HTMLElement | null) => {
      observer.disconnect();
      clearTimeout(timer);
      resolve(element);
    };
    const observer = new MutationObserver(() => {
      const element = document.getElementById(id);
      if (element) {
        finish(element);
      }
    });
    const timer = setTimeout(() => finish(null), timeoutMs);
    observer.observe(document.body, { childList: true, subtree: true });
  });
}
