import { poll } from "../poll";
import { DIALOG } from "../selectors";

/** Post-login route offering the browser extension, shown until it is dismissed once. */
export const SETUP_EXTENSION_URL = /#\/setup-extension/;

/** Onboarding modals that pop up over the vault after login, and the button dismissing each. */
const ONBOARDING_DIALOGS = [
  { heading: "You're in! Welcome to Bitwarden", dismiss: "Skip" },
  { heading: "Get the extension for easy vault access", dismiss: "Skip" },
  // Introduces the redesigned vault to existing accounts (libs/vault new-experience-dialog).
  { heading: "Bitwarden has a new look", dismiss: "Close" },
  // Tours invite links to an organization's admins in the Admin Console.
  { heading: "Invite your whole team with a single link", dismiss: "Skip" },
];
const ADD_IT_LATER_BUTTON = "button=Add it later";
const SKIP_TO_WEB_APP_LINK = "a=Skip to web app";
const DISMISS_TIMEOUT_MS = 15_000;
// Dialogs open asynchronously after login, and one can follow another.
const QUIET_PERIOD_MS = 2_000;
const DISMISS_INTERVAL_MS = 250;

/** Dismisses the extension pitch, which otherwise stands between login and the vault. */
export async function skipExtensionSetup(driver: WebdriverIO.Browser) {
  if (!SETUP_EXTENSION_URL.test(await driver.getUrl())) {
    return;
  }

  // With the extension installed, the page links straight to the vault. Otherwise
  // "Add it later" opens a dialog carrying that link.
  const addItLater = driver.$(ADD_IT_LATER_BUTTON);
  const skip = driver.$(SKIP_TO_WEB_APP_LINK);
  await poll(async () => (await addItLater.isDisplayed()) || (await skip.isDisplayed()), Boolean, {
    message: "the extension pitch to offer a way out",
  });

  if (await addItLater.isDisplayed()) {
    await addItLater.click();
  }

  await skip.click();
}

/**
 * Skips the onboarding modals that open over the vault, until none shows up for a while. Call it
 * where the client has just loaded: after login, after an unlock, after a window opens, after entering the Admin Console.
 */
export async function skipOnboardingDialogs(driver: WebdriverIO.Browser) {
  let lastDismissal = Date.now();

  await driver.waitUntil(
    async () => {
      if ((await dismissVisibleDialogs(driver)) > 0) {
        lastDismissal = Date.now();
      }

      return Date.now() - lastDismissal >= QUIET_PERIOD_MS;
    },
    {
      timeout: DISMISS_TIMEOUT_MS,
      interval: DISMISS_INTERVAL_MS,
      timeoutMsg: "Onboarding dialogs kept reappearing",
    },
  );
}

/**
 * Clicks the dismiss button of every onboarding dialog on screen and returns how many it clicked.
 * The click is dispatched to the button itself: a dialog can sit under another one, e.g. desktop
 * settings opened from the app menu, and a pointer click would hit whatever covers its button.
 */
export function dismissVisibleDialogs(driver: WebdriverIO.Browser): Promise<number> {
  return driver.execute(
    (dialogSelector, dialogs) => {
      let dismissed = 0;

      for (const dialog of Array.from(document.querySelectorAll<HTMLElement>(dialogSelector))) {
        const entry = dialogs.find(({ heading }) => dialog.innerText.includes(heading));
        // Icon buttons, like the new-look dialog's close button, carry their name in aria-label only.
        const button = Array.from(dialog.querySelectorAll("button")).find((candidate) =>
          (candidate.innerText.trim() || candidate.getAttribute("aria-label"))
            ?.toLowerCase()
            .includes(entry?.dismiss.toLowerCase() ?? ""),
        );

        if (entry != null && button != null) {
          button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          dismissed++;
        }
      }

      return dismissed;
    },
    DIALOG,
    ONBOARDING_DIALOGS,
  );
}
