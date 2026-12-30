import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherIconDetails } from "@bitwarden/common/vault/icon/build-cipher-icon";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import {
  InlineMenuFillConfirmationCommand,
  InlineMenuFillType,
} from "../../enums/autofill-overlay.enum";
import AutofillField from "../../models/autofill-field";
import AutofillPageDetails from "../../models/autofill-page-details";
import { PageDetail } from "../../services/abstractions/autofill.service";

export type TabId = NonNullable<chrome.tabs.Tab["id"]>;

export type FrameId = NonNullable<chrome.runtime.MessageSender["frameId"]>;

type PageDetailsByFrame = Map<FrameId, PageDetail>;

export type PageDetailsForTab = Record<TabId, PageDetailsByFrame>;

export type SubFrameOffsetData = {
  top: number;
  left: number;
  url?: string;
  frameId?: number;
  parentFrameIds?: number[];
  isCrossOriginSubframe?: boolean;
  isMainFrame?: boolean;
  hasParentFrame?: boolean;
} | null;

type SubFrameOffsetsByFrame = Map<FrameId, SubFrameOffsetData>;

export type SubFrameOffsetsForTab = Record<TabId, SubFrameOffsetsByFrame>;

export type UpdateOverlayCiphersParams = {
  updateAllCipherTypes: boolean;
  refocusField: boolean;
};

export type FocusedFieldData = {
  focusedFieldStyles: Partial<CSSStyleDeclaration>;
  focusedFieldRects: Partial<DOMRect>;
  inlineMenuFillType?: InlineMenuFillType;
  tabId?: number;
  frameId?: number;
  accountCreationFieldType?: string;
  showPasskeys?: boolean;
  focusedFieldForm?: string;
  focusedFieldOpid?: string;
};

export type InlineMenuElementPosition = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export type FieldRect = {
  bottom: number;
  height: number;
  left: number;
  right: number;
  top: number;
  width: number;
  x: number;
  y: number;
};

export type InlineMenuPosition = {
  button?: InlineMenuElementPosition | null;
  list?: InlineMenuElementPosition | null;
};

export const PasswordGenerateRequestSource = Object.freeze({
  Clipboard: "clipboard",
  InlineMenu: "inline-menu",
  InlineMenuInit: "inline-menu/init",
} as const);
export type PasswordGenerateRequestSource =
  (typeof PasswordGenerateRequestSource)[keyof typeof PasswordGenerateRequestSource];

export type NewLoginCipherData = {
  uri?: string;
  hostname: string;
  username: string;
  password: string;
};

export type NewCardCipherData = {
  cardholderName: string;
  number: string;
  expirationMonth: string;
  expirationYear: string;
  expirationDate?: string;
  cvv: string;
};

export type NewIdentityCipherData = {
  title: string;
  firstName: string;
  middleName: string;
  lastName: string;
  fullName: string;
  address1: string;
  address2: string;
  address3: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  company: string;
  phone: string;
  email: string;
  username: string;
};

export type OverlayAddNewItemMessage = {
  addNewCipherType?: CipherType;
  login?: NewLoginCipherData;
  card?: NewCardCipherData;
  identity?: NewIdentityCipherData;
};

export type CurrentAddNewItemData = OverlayAddNewItemMessage & {
  sender: chrome.runtime.MessageSender;
};

export type CloseInlineMenuMessage = {
  forceCloseInlineMenu?: boolean;
  overlayElement?: string;
};

export type ToggleInlineMenuHiddenMessage = {
  isInlineMenuHidden?: boolean;
  setTransparentInlineMenu?: boolean;
};

export type UpdateInlineMenuVisibilityMessage = {
  overlayElement?: string;
  isVisible?: boolean;
  forceUpdate?: boolean;
};

export type OverlayBackgroundExtensionMessage = {
  command: string;
  portKey?: string;
  tab?: chrome.tabs.Tab;
  sender?: string;
  details?: AutofillPageDetails;
  isFieldCurrentlyFocused?: boolean;
  isFieldCurrentlyFilling?: boolean;
  subFrameData?: SubFrameOffsetData;
  focusedFieldData?: FocusedFieldData;
  focusedFieldValue?: string;
  allFieldsRect?: AutofillField[];
  isOpeningFullInlineMenu?: boolean;
  styles?: Partial<CSSStyleDeclaration>;
  iframeSrc?: string;
  iframeTargetedFields?: { selector: string; fieldType: string; formCategory?: string }[];
} & OverlayAddNewItemMessage &
  CloseInlineMenuMessage &
  ToggleInlineMenuHiddenMessage &
  UpdateInlineMenuVisibilityMessage;

export type OverlayPortCommand =
  | "fillCipher"
  | "addNewVaultItem"
  | "viewCipher"
  | "redirectFocus"
  | "updateHeight"
  | "buttonClicked"
  | "blurred"
  | "updateColorScheme"
  | "unlockVault"
  | "refreshGeneratedPassword"
  | "fillGeneratedPassword";

export type OverlayPortMessage = {
  command: OverlayPortCommand;
  direction?: "up" | "down" | "left" | "right";
  inlineMenuCipherId?: string;
  addNewCipherType?: CipherType;
  usePasskey?: boolean;
  height?: number;
  backgroundColorScheme?: "light" | "dark";
  viewsCipherData?: InlineMenuCipherData;
  loginUrl?: string;
  fillGeneratedPassword?: boolean;
  requestId?: string;
  confirmed?: boolean;
  elapsedMilliseconds?: number;
};

/**
 * Sent by the background to the inline menu button container frame to show a native
 * confirmation dialog before filling a cipher without a URI matching strategy.
 */
export type InlineMenuFillConfirmationRequestMessage = {
  command: typeof InlineMenuFillConfirmationCommand.Request;
  requestId: string;
  confirmationText: string;
};

/**
 * Sent by the inline menu button container frame over its own port with the user's answer
 * and how long the native dialog call blocked.
 */
export type InlineMenuFillConfirmationResponseMessage = {
  command: typeof InlineMenuFillConfirmationCommand.Response;
  requestId: string;
  confirmed: boolean;
  elapsedMilliseconds: number;
  portKey: string | undefined;
};

export type InlineMenuCipherData = {
  id: string;
  name: string;
  type: CipherType;
  reprompt: CipherRepromptType;
  favorite: boolean;
  icon: CipherIconDetails;
  accountCreationFieldType?: string;
  login?: {
    totp?: string;
    totpField?: boolean;
    totpCodeTimeInterval?: number;
    username?: string;
    passkey: {
      rpName: string;
      userName: string;
    } | null;
  };
  card?: string;
  identity?: {
    fullName: string;
    username?: string;
  };
};

export type BuildCipherDataParams = {
  inlineMenuCipherId: string;
  cipher: CipherView;
  iconsServerUrl: string | null;
  showFavicons?: boolean;
  showInlineMenuAccountCreation?: boolean;
  hasPasskey?: boolean;
  identityData?: { fullName: string; username?: string };
};

export type BackgroundMessageParam = {
  message: OverlayBackgroundExtensionMessage;
};

export type BackgroundSenderParam = {
  sender: chrome.runtime.MessageSender & {
    tab: NonNullable<chrome.runtime.MessageSender["tab"]>;
    frameId: FrameId;
  };
};

export type BackgroundOnMessageHandlerParams = BackgroundMessageParam & BackgroundSenderParam;

export type OverlayBackgroundExtensionMessageHandlers = {
  [key: string]: CallableFunction;
  autofillOverlayElementClosed: ({ message, sender }: BackgroundOnMessageHandlerParams) => void;
  autofillOverlayAddNewVaultItem: ({ message, sender }: BackgroundOnMessageHandlerParams) => void;
  triggerAutofillOverlayReposition: ({ sender }: BackgroundSenderParam) => void;
  checkIsInlineMenuCiphersPopulated: ({ sender }: BackgroundSenderParam) => void;
  updateFocusedFieldData: ({ message, sender }: BackgroundOnMessageHandlerParams) => void;
  updateIsFieldCurrentlyFocused: ({ message, sender }: BackgroundOnMessageHandlerParams) => void;
  checkIsFieldCurrentlyFocused: () => boolean;
  updateIsFieldCurrentlyFilling: ({ message }: BackgroundMessageParam) => void;
  checkIsFieldCurrentlyFilling: () => boolean;
  getAutofillInlineMenuVisibility: () => void;
  openAutofillInlineMenu: ({ message, sender }: BackgroundOnMessageHandlerParams) => Promise<void>;
  getInlineMenuCardsVisibility: () => void;
  getFilterInlineMenuSettingValue: () => void;
  updateFocusedFieldValue: ({ message, sender }: BackgroundOnMessageHandlerParams) => void;
  getInlineMenuIdentitiesVisibility: () => void;
  getInlineMenuSshKeysVisibility: () => void;
  closeAutofillInlineMenu: ({ message, sender }: BackgroundOnMessageHandlerParams) => void;
  checkAutofillInlineMenuFocused: ({ sender }: BackgroundSenderParam) => void;
  focusAutofillInlineMenuList: () => void;
  getAutofillInlineMenuPosition: () => InlineMenuPosition;
  updateAutofillInlineMenuElementIsVisibleStatus: ({
    message,
    sender,
  }: BackgroundOnMessageHandlerParams) => void;
  checkIsAutofillInlineMenuButtonVisible: () => void;
  checkIsAutofillInlineMenuListVisible: () => void;
  getCurrentTabFrameId: ({ sender }: BackgroundSenderParam) => number | undefined;
  updateSubFrameData: ({ message, sender }: BackgroundOnMessageHandlerParams) => void;
  triggerSubFrameFocusInRebuild: ({ sender }: BackgroundSenderParam) => void;
  destroyAutofillInlineMenuListeners: ({
    message,
    sender,
  }: BackgroundOnMessageHandlerParams) => void;
  collectPageDetailsResponse: ({ message, sender }: BackgroundOnMessageHandlerParams) => void;
  fido2AbortRequest: ({ sender }: BackgroundSenderParam) => void;
  routeTargetedFieldsToFrame: ({ message, sender }: BackgroundOnMessageHandlerParams) => void;
};

export type PortMessageParam = {
  message: OverlayPortMessage;
};

export type PortConnectionParam = {
  port: chrome.runtime.Port & {
    sender: NonNullable<chrome.runtime.Port["sender"]>;
  };
};

export type PortOnMessageHandlerParams = PortMessageParam & PortConnectionParam;

export type InlineMenuButtonPortMessageHandlers = {
  [key: string]: CallableFunction;
  triggerDelayedAutofillInlineMenuClosure: () => void;
  autofillInlineMenuButtonClicked: ({ port }: PortConnectionParam) => void;
  autofillInlineMenuBlurred: () => void;
  redirectAutofillInlineMenuFocusOut: ({ message, port }: PortOnMessageHandlerParams) => void;
  updateAutofillInlineMenuColorScheme: () => void;
  autofillInlineMenuCipherFillConfirmationResponse: ({
    message,
    port,
  }: PortOnMessageHandlerParams) => void;
};

export type InlineMenuListPortMessageHandlers = {
  [key: string]: CallableFunction;
  checkAutofillInlineMenuButtonFocused: ({ port }: PortConnectionParam) => void;
  autofillInlineMenuBlurred: ({ port }: PortConnectionParam) => void;
  unlockVault: ({ port }: PortConnectionParam) => void;
  fillAutofillInlineMenuCipher: ({ message, port }: PortOnMessageHandlerParams) => void;
  addNewVaultItem: ({ message, port }: PortOnMessageHandlerParams) => void;
  viewSelectedCipher: ({ message, port }: PortOnMessageHandlerParams) => void;
  redirectAutofillInlineMenuFocusOut: ({ message, port }: PortOnMessageHandlerParams) => void;
  updateAutofillInlineMenuListHeight: ({ message, port }: PortOnMessageHandlerParams) => void;
  refreshGeneratedPassword: () => Promise<void>;
  fillGeneratedPassword: ({ port }: PortConnectionParam) => Promise<void>;
  refreshOverlayCiphers: () => Promise<void>;
  showAllInlineMenuItems: ({ port }: PortConnectionParam) => void;
};

export interface OverlayBackground {
  init(): Promise<void>;
  removePageDetails(tabId: number): void;
  updateOverlayCiphers(updateAllCipherTypes?: boolean): Promise<void>;
}
