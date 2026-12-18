import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import type AutofillField from "../models/autofill-field";
import type { AutoFillOptions, PageDetail } from "../types";
import { AutofillTriageResponse } from "../types/autofill-triage";
import type { CancellationToken } from "../utils/cancellation";

import type { FillResult } from "./types";
import type { FillOptions } from "./workflow";

/**
 * The single owner of fill execution in the background. Every fill of a page, and every collect of
 * its details, goes through it, so the fills and collects that touch a tab never interleave, and a
 * fill reaches only the tab, document, and account it was requested for.
 *
 * IMPORTANT: Every fill and collect waits for fill targeting to be in its tab's enabled set before it
 * touches the page. The wait has no deadline. On a tab that never enables fill targeting, a request without a token waits
 * until the tab is removed, its frame is lost, or the active account locks, logs out, or switches.
 * Pass a `cancellation` to bound it.
 */
export abstract class AutofillOrchestrator {
  /**
   * Starts the fills the extension makes on its own. From then on, a page that loads is filled when
   * the autofill-on-page-load setting is on and the account that saw it load is the active,
   * unlocked account; and each step of an auto-submit login is filled and submitted. Call once,
   * when the background starts, after the lifecycle service is initialized.
   */
  abstract init(): void;

  /**
   * Fills the active tab with the next login for its URL, as the keyboard shortcut does. Each fill
   * advances the URL's rotation, so repeated requests cycle through the logins that fit. When the
   * user has a master password, a login that requires the reprompt opens it and is skipped, and the
   * rotation advances past it. A fill copies the login's TOTP code when the user's preference
   * permits, and refreshes the inline menu's ciphers.
   *
   * Returns nothing, so a refused fill gives the caller no signal. A request for a tab without an
   * id is dropped, with a warning.
   *
   * @param cancellation Cancels the fill before it fills anything. The fill is also cancelled when
   * its tab is removed, or the active account locks, logs out, or switches.
   */
  abstract autofillActiveTabFromCommand(
    tab: chrome.tabs.Tab,
    cancellation?: CancellationToken,
  ): void;

  /**
   * Fills the active tab with the next cipher of a type: the next login for the tab's URL, or the
   * next card or identity. Each fill advances the type's rotation, so repeated requests cycle. When
   * the user has a master password, a cipher that requires the reprompt opens it and is skipped,
   * and the rotation advances past it. The fill copies no TOTP code, and leaves the inline menu's
   * ciphers as they are.
   *
   * Returns nothing, so a refused fill gives the caller no signal. A request for a tab without an
   * id, or for another type, is dropped, with a warning.
   *
   * @param cancellation Cancels the fill before it fills anything. The fill is also cancelled when
   * its tab is removed, or the active account locks, logs out, or switches.
   */
  abstract autofillActiveTabForCipherType(
    tab: chrome.tabs.Tab,
    cipherType: CipherType,
    cancellation?: CancellationToken,
  ): void;

  /**
   * Collects a tab's page details, for a caller that reads the page without filling it. It waits
   * for the fills of the tab requested before it, and for fill targeting to be in the tab's enabled
   * set; that wait has no deadline.
   *
   * @param tab The tab to collect from
   * @param frameId When set, collect only this frame; otherwise every frame
   * @param cancellation Ends the collect. The collect also ends when its tab is removed, its frame
   * is lost, or the active account locks, logs out, or switches.
   * @returns The details of each frame that answered, once their answers settle. Empty when no
   * frame answers, the tab has no id, the tab's enabled set is no longer known, or the collect ends
   * first.
   */
  abstract collectPageDetails(
    tab: chrome.tabs.Tab,
    frameId?: number,
    cancellation?: CancellationToken,
  ): Promise<PageDetail[]>;

  /**
   * Asks a tab, or one of its frames, for its autofill-triage analysis. It waits for the fills of
   * the tab requested before it, and for fill targeting to be in the tab's enabled set; that wait has
   * no deadline.
   *
   * @param tabId The tab to analyze
   * @param frameId When set, analyze only this frame
   * @param cancellation Ends the request. The request also ends when its tab is removed, its frame
   * is lost, or the active account locks, logs out, or switches.
   * @returns The analysis. `undefined` when the tab has no receiver or does not answer, the tab's
   * enabled set is no longer known, or the request ends first.
   */
  abstract collectAutofillTriage(
    tabId: number,
    frameId?: number,
    cancellation?: CancellationToken,
  ): Promise<AutofillTriageResponse | undefined>;

  /**
   * Fills a cipher that is not saved in the vault into a tab, from page details the caller already
   * holds; it collects nothing. The options that decide whether an untrusted iframe is filled, and
   * whether the fill submits, are ignored.
   *
   * The fill does not ask for the master password. Its cipher is one not saved in the vault, such
   * as a generated password, which requires no reprompt; a cipher that requires one is `Denied`.
   *
   * @param cancellation Cancels the fill before it fills anything. The fill is also cancelled when
   * its tab is removed, or the active account locks, logs out, or switches.
   * @returns The fill's {@link FillResult}. Among the cases: `Absent` when the page details offer
   * no fields; `Denied` when the tab has no id, is not the active tab, or the page details belong
   * to another tab; `Cancelled`, before any work, when the token is already cancelled.
   */
  abstract fillUnsavedCipher(
    options: AutoFillOptions,
    cancellation?: CancellationToken,
  ): Promise<FillResult>;

  /**
   * Collects a tab's page details and fills the cipher the user chose in the inline menu into it.
   *
   * When the user has a master password, a cipher that requires the reprompt opens it, and the fill
   * is `Denied`; the user's confirmation fills it through another request. A caller that asks first
   * avoids the denial.
   *
   * @param options The caller's options, such as the focused field.
   * @param fields Which of the collected fields the fill may fill; every field when absent
   * @param cancellation Cancels the fill before it fills anything. The fill is also cancelled when
   * its tab is removed, or the active account locks, logs out, or switches.
   * @returns The fill's {@link FillResult}. Among the cases: `Absent` when the page offers none of
   * the fields `fields` allows; `Denied` when the tab has no id, or is not the active tab;
   * `Cancelled`, before any work, when the token is already cancelled.
   */
  abstract fillInlineMenuCipher(
    tab: chrome.tabs.Tab,
    cipher: CipherView,
    options?: FillOptions,
    fields?: (field: AutofillField) => boolean,
    cancellation?: CancellationToken,
  ): Promise<FillResult>;

  /**
   * Collects a tab's page details and fills the given cipher into it.
   *
   * When the user has a master password, a cipher that requires the reprompt opens it, and the fill
   * is `Denied`; the user's confirmation fills it through another request. A caller that asks first
   * avoids the denial.
   *
   * @param cancellation Cancels the fill before it fills anything. The fill is also cancelled when
   * its tab is removed, or the active account locks, logs out, or switches.
   * @returns The fill's {@link FillResult}. Among the cases: `Absent` when the page offers no
   * fields; `Denied` when the tab has no id, or is not the active tab; `Cancelled`, before any
   * work, when the token is already cancelled.
   */
  abstract autofillTabWithCipher(
    tab: chrome.tabs.Tab,
    cipher: CipherView,
    options?: FillOptions,
    cancellation?: CancellationToken,
  ): Promise<FillResult>;

  /**
   * Collects a tab's page details and fills the given cipher into it, omitting the active-tab
   * verification.
   *
   * DANGER: a fill from this method can land on a tab the user is not looking at. It must NEVER be
   * reachable from a message a content script can place. Call it only after confirming the sender
   * is an extension page.
   *
   * The fill does not ask for the master password: the caller confirms the reprompt for a cipher
   * that requires one before it calls.
   *
   * @param cancellation Cancels the fill before it fills anything. The fill is also cancelled when
   * its tab is removed, or the active account locks, logs out, or switches.
   * @returns The fill's {@link FillResult}. Among the cases: `Absent` when the page offers no
   * fields; `Denied` when the tab has no id; `Cancelled`, before any work, when the token is
   * already cancelled.
   */
  abstract unsafeAutofillTabWithCipher(
    tab: chrome.tabs.Tab,
    cipher: CipherView,
    options?: FillOptions,
    cancellation?: CancellationToken,
  ): Promise<FillResult>;
}
