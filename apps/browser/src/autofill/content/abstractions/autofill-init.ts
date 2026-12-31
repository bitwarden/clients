import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { CipherType } from "@bitwarden/common/vault/enums";

import { AutofillOverlayElementType } from "../../enums/autofill-overlay.enum";
import AutofillScript from "../../models/autofill-script";
import type { AutofillMonitor, AutofillSensor, Sensor } from "../monitoring";

export type AutofillExtensionMessage = {
  command: string;
  tab?: chrome.tabs.Tab;
  sender?: string;
  fillScript?: AutofillScript;
  url?: string;
  subFrameUrl?: string;
  subFrameId?: string;
  pageDetailsUrl?: string;
  showAnimations?: boolean;
  ciphers?: any;
  isInlineMenuHidden?: boolean;
  overlayElement?: AutofillOverlayElementType;
  isFocusingFieldElement?: boolean;
  authStatus?: AuthenticationStatus;
  isOpeningFullInlineMenu?: boolean;
  addNewCipherType?: CipherType;
  ignoreFieldFocus?: boolean;
  iframeTargetedFields?: { selector: string; fieldType: string; formCategory?: string }[];
  data?: {
    direction?: "previous" | "next" | "current";
    forceCloseInlineMenu?: boolean;
  };
};

export type AutofillExtensionMessageParam = { message: AutofillExtensionMessage };

export type AutofillExtensionMessageHandlers = {
  [key: string]: CallableFunction;
  collectPageDetails: ({ message }: AutofillExtensionMessageParam) => void;
  collectPageDetailsImmediately: ({ message }: AutofillExtensionMessageParam) => void;
  collectAutofillTriage: () => void;
  fillForm: ({ message }: AutofillExtensionMessageParam) => void;
  applyTargetedFields: ({ message }: AutofillExtensionMessageParam) => void;
  clearTargetingRulesCache: () => void;
};

/**
 * The autofill content script. It acts like a fill-targeting sensor without being one, and it
 * registers the fill-targeting services with the frame's monitor.
 */
export interface AutofillInit extends AutofillSensor<typeof Sensor.FillTargeting> {
  /**
   * Sets up the extension message listeners and registers the fill-targeting implementations with
   * `monitor`. Call it once, with the frame's monitor.
   */
  init(monitor: AutofillMonitor): void;
  /** Destroys the content script. Call it after disposing the frame's monitor. */
  destroy(): void;
}
