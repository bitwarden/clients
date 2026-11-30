/** Pages of the desktop Settings view, matching the `page()` signal in `SettingsComponent`. */
export type SettingsSearchPage =
  | "account"
  | "premium"
  | "security"
  | "emergencyAccess"
  | "vault"
  | "general"
  | "integrations"
  | "advanced";

export interface SettingsSearchPageInfo {
  /** i18n key of the page name shown in the Settings nav. */
  readonly labelKey: string;
  /** i18n key of the nav group the page belongs to (e.g. "Account settings"). */
  readonly scopeLabelKey: string;
}

export const SETTINGS_SEARCH_PAGES: Readonly<Record<SettingsSearchPage, SettingsSearchPageInfo>> = {
  account: { labelKey: "account", scopeLabelKey: "settingsNavAccount" },
  premium: { labelKey: "premium", scopeLabelKey: "settingsNavAccount" },
  security: { labelKey: "security", scopeLabelKey: "settingsNavAccount" },
  emergencyAccess: { labelKey: "emergencyAccess", scopeLabelKey: "settingsNavAccount" },
  vault: { labelKey: "vault", scopeLabelKey: "settingsNavAccount" },
  general: { labelKey: "general", scopeLabelKey: "settingsNavDevice" },
  integrations: { labelKey: "integrationsHeader", scopeLabelKey: "settingsNavDevice" },
  advanced: { labelKey: "advancedHeader", scopeLabelKey: "settingsNavDevice" },
};

/** Every searchable setting row, in page and template order (this order is the tiebreak order of results). */
export const SETTINGS_SEARCH_ENTRY_IDS = Object.freeze([
  "profileName",
  "changeEmail",
  "avatarColor",
  "deauthorizeSessions",
  "purgeVault",
  "deleteAccount",
  "premiumStatus",
  "licenseFile",
  "unlockWithPin",
  "unlockWithBiometrics",
  "requireMasterPasswordOnAppRestart",
  "autoPromptBiometrics",
  "sessionTimeout",
  "changePassword",
  "fingerprintPhrase",
  "newDeviceLoginProtection",
  "twoFactorWebVault",
  "passkeyLogin",
  "kdfSettings",
  "apiKey",
  "emergencyAccessTrusted",
  "emergencyAccessGrantee",
  "syncVault",
  "clearClipboard",
  "minimizeOnCopyToClipboard",
  "theme",
  "language",
  "showFavicons",
  "showQuickCopyActions",
  "runInBackground",
  "openAtLogin",
  "enableSshAgent",
  "sshAgentSetup",
  "sshAgentPromptBehavior",
  "agentAccessUnavailable",
  "enableAgentAccess",
  "agentAccessConnect",
  "agentAccessPromptBehavior",
  "duckDuckGoBrowserIntegration",
  "passkeyProvider",
  "autotype",
  "autotypeGa",
  "allowScreenshots",
  "hardwareAcceleration",
] as const);

export type SettingsSearchEntryId = (typeof SETTINGS_SEARCH_ENTRY_IDS)[number];

export interface SettingsSearchEntry {
  readonly id: SettingsSearchEntryId;
  readonly page: SettingsSearchPage;
  /** i18n key of the row's visible label. */
  readonly labelKey: string;
  /** i18n key of the row's visible description, if any. */
  readonly descriptionKey?: string;
  /** i18n keys of extra searchable text: the card header, alternate labels, and localized synonyms. */
  readonly keywords?: readonly string[];
  /** DOM id of the row element in the Settings template, used to scroll to and focus the row. */
  readonly rowId: string;
}

/**
 * Decides whether a setting row is currently rendered. Supplied by the host, which owns the
 * platform and state conditionals; the registry never hard-codes visibility.
 */
export type SettingsSearchVisibility = (entryId: SettingsSearchEntryId) => boolean;

/** Resolves an i18n key to display text. */
export type SettingsSearchTranslate = (key: string) => string;

type EntryDefinition = Omit<SettingsSearchEntry, "id" | "rowId">;

/** Keyed by id so the compiler enforces exactly one definition per `SettingsSearchEntryId`. */
const DEFINITIONS: Readonly<Record<SettingsSearchEntryId, EntryDefinition>> = {
  profileName: {
    page: "account",
    labelKey: "profile",
    keywords: ["name", "settingsSearchKeywordsProfileVfo1"],
  },
  changeEmail: {
    page: "account",
    labelKey: "changeEmail",
    keywords: ["profile", "email"],
  },
  avatarColor: {
    page: "account",
    labelKey: "avatarColorVfo1",
    descriptionKey: "avatarColorDescVfo1",
    keywords: ["profile", "settingsSearchKeywordsAvatarVfo1"],
  },
  deauthorizeSessions: {
    page: "account",
    labelKey: "deauthorizeSessions",
    descriptionKey: "deauthorizeSessionsRowDescVfo1",
    keywords: ["dangerZone", "settingsSearchKeywordsDeauthorizeSessionsVfo1"],
  },
  purgeVault: {
    page: "account",
    labelKey: "purgeVault",
    descriptionKey: "purgeVaultRowDescVfo1",
    keywords: ["dangerZone", "settingsSearchKeywordsPurgeVaultVfo1"],
  },
  deleteAccount: {
    page: "account",
    labelKey: "deleteAccount",
    descriptionKey: "deleteAccountRowDescVfo1",
    keywords: ["dangerZone", "settingsSearchKeywordsDeleteAccountVfo1"],
  },
  premiumStatus: {
    page: "premium",
    labelKey: "premiumMembership",
    keywords: ["settingsSearchKeywordsPremiumVfo1"],
  },
  licenseFile: {
    page: "premium",
    labelKey: "licenseFile",
    keywords: ["premiumLicenseHeaderVfo1", "updateLicense", "uploadLicense"],
  },
  changePassword: {
    page: "security",
    labelKey: "masterPassword",
    descriptionKey: "changeMasterPasswordDescVfo1",
    keywords: [
      "signInAndSecurityVfo1",
      "changeMasterPassword",
      "settingsSearchKeywordsPasswordVfo1",
    ],
  },
  fingerprintPhrase: {
    page: "security",
    labelKey: "fingerprintPhrase",
    descriptionKey: "fingerprintPhraseDescVfo1",
    keywords: ["signInAndSecurityVfo1", "viewFingerprintPhraseVfo1"],
  },
  newDeviceLoginProtection: {
    page: "security",
    labelKey: "newDeviceLoginProtectionTitleVfo1",
    descriptionKey: "newDeviceLoginProtectionDescVfo1",
    keywords: ["signInAndSecurityVfo1", "settingsSearchKeywordsNewDeviceVfo1"],
  },
  twoFactorWebVault: {
    page: "security",
    labelKey: "twoStepLogin",
    keywords: ["twoStepLoginWebVaultOnlyVfo1", "settingsSearchKeywordsTwoStepVfo1"],
  },
  passkeyLogin: {
    page: "security",
    labelKey: "logInWithPasskey",
    descriptionKey: "loginWithPasskeyInfo",
    keywords: ["settingsPasskeyLoginWebVaultOnlyVfo1", "settingsSearchKeywordsPasskeyLoginVfo1"],
  },
  kdfSettings: {
    page: "security",
    labelKey: "encKeySettings",
    descriptionKey: "encryptionKeySettingsIncreaseImproveSecurity",
    keywords: ["settingsEncryptionKeyHeaderVfo1", "settingsSearchKeywordsKdfVfo1"],
  },
  apiKey: {
    page: "security",
    labelKey: "personalApiKeyVfo1",
    descriptionKey: "userApiKeyDesc",
    keywords: ["apiKey", "viewApiKey", "rotateApiKey", "settingsSearchKeywordsApiKeyVfo1"],
  },
  emergencyAccessTrusted: {
    page: "emergencyAccess",
    labelKey: "trustedEmergencyContacts",
    descriptionKey: "emergencyAccessDesc",
    keywords: ["addEmergencyContact", "settingsSearchKeywordsEmergencyAccessVfo1"],
  },
  emergencyAccessGrantee: {
    page: "emergencyAccess",
    labelKey: "designatedEmergencyContacts",
    descriptionKey: "designatedEmergencyContactsDescVfo1",
    keywords: ["settingsSearchKeywordsEmergencyAccessVfo1"],
  },
  sessionTimeout: {
    page: "security",
    labelKey: "sessionTimeoutHeader",
    keywords: [
      "vaultTimeout",
      "vaultTimeout1",
      "sessionTimeoutSettingsAction",
      "settingsSearchKeywordsTimeoutVfo1",
    ],
  },
  unlockWithPin: {
    page: "security",
    labelKey: "unlockWithPin",
    keywords: ["unlockMethodsHeader"],
  },
  unlockWithBiometrics: {
    page: "security",
    labelKey: "unlockWithBiometrics",
    keywords: [
      "unlockMethodsHeader",
      "unlockWithTouchId",
      "unlockWithWindowsHello",
      "unlockWithPolkit",
      "settingsSearchKeywordsBiometricsVfo1",
    ],
  },
  requireMasterPasswordOnAppRestart: {
    page: "security",
    labelKey: "requireMasterPasswordOnAppRestart",
    descriptionKey: "requireMasterPasswordOnAppRestartDescVfo1",
    keywords: ["unlockMethodsHeader", "requireMasterPasswordOrPinOnAppRestart"],
  },
  autoPromptBiometrics: {
    page: "security",
    labelKey: "autoPromptTouchId",
    keywords: ["unlockMethodsHeader", "settingsSearchKeywordsBiometricsVfo1"],
  },
  syncVault: {
    page: "vault",
    labelKey: "syncVaultHeading",
    keywords: ["syncHeader", "syncNow", "lastSyncLabel"],
  },
  clearClipboard: {
    page: "vault",
    labelKey: "clearClipboard",
    descriptionKey: "clearClipboardDesc",
    keywords: ["clipboardHeader"],
  },
  minimizeOnCopyToClipboard: {
    page: "vault",
    labelKey: "minimizeOnCopyToClipboard",
    descriptionKey: "minimizeOnCopyToClipboardDescVfo1",
    keywords: ["clipboardHeader"],
  },
  theme: {
    page: "general",
    labelKey: "theme",
    descriptionKey: "themeDescVfo1",
    keywords: ["appearanceHeader", "settingsSearchKeywordsThemeVfo1"],
  },
  language: {
    page: "general",
    labelKey: "language",
    descriptionKey: "languageDescVfo1",
    keywords: ["appearanceHeader"],
  },
  showFavicons: {
    page: "general",
    labelKey: "showIconsChangePasswordUrls",
    descriptionKey: "showIconsChangePasswordUrlsDesc",
    keywords: ["vaultDisplayHeader"],
  },
  showQuickCopyActions: {
    page: "general",
    labelKey: "showQuickCopyActionsInVault",
    descriptionKey: "showQuickCopyActionsInVaultDesc",
    keywords: ["vaultDisplayHeader"],
  },
  runInBackground: {
    page: "general",
    labelKey: "runInBackground",
    descriptionKey: "runInBackgroundDescVfo1",
    keywords: ["startupHeader"],
  },
  openAtLogin: {
    page: "general",
    labelKey: "openAtLogin",
    descriptionKey: "openAtLoginDesc",
    keywords: ["startupHeader"],
  },
  enableSshAgent: {
    page: "integrations",
    labelKey: "enableSshAgent",
    descriptionKey: "enableSshAgentDesc",
    keywords: ["sshAgentHeader"],
  },
  sshAgentSetup: {
    page: "integrations",
    labelKey: "sshAgentSetupStatusLabel",
    keywords: ["sshAgentHeader"],
  },
  sshAgentPromptBehavior: {
    page: "integrations",
    labelKey: "sshAgentPromptBehaviorVfo1",
    descriptionKey: "sshAgentPromptBehaviorDesc",
    keywords: ["sshAgentHeader"],
  },
  agentAccessUnavailable: {
    page: "integrations",
    labelKey: "allowAgentAccess",
    descriptionKey: "agentAccessUnavailableMacAppStore",
    keywords: ["agentAccessHeader", "settingsSearchKeywordsAgentAccessVfo1"],
  },
  enableAgentAccess: {
    page: "integrations",
    labelKey: "allowAgentAccess",
    descriptionKey: "allowAgentAccessDesc",
    keywords: ["agentAccessHeader", "settingsSearchKeywordsAgentAccessVfo1"],
  },
  agentAccessConnect: {
    page: "integrations",
    labelKey: "agentAccessConnectAgent",
    descriptionKey: "agentAccessConnectAgentDesc",
    keywords: ["agentAccessHeader", "settingsSearchKeywordsAgentAccessVfo1"],
  },
  agentAccessPromptBehavior: {
    page: "integrations",
    labelKey: "agentAccessPromptBehavior",
    descriptionKey: "agentAccessPromptBehaviorDesc",
    keywords: ["agentAccessHeader", "settingsSearchKeywordsAgentAccessVfo1"],
  },
  duckDuckGoBrowserIntegration: {
    page: "integrations",
    labelKey: "enableDuckDuckGoBrowserIntegration",
    descriptionKey: "enableDuckDuckGoBrowserIntegrationDesc",
    keywords: ["browsersHeader"],
  },
  passkeyProvider: {
    page: "integrations",
    labelKey: "passkeyProvider",
    descriptionKey: "passkeyProviderDesc",
    keywords: ["passkeysHeader", "manageInSystemSettings"],
  },
  autotype: {
    page: "integrations",
    labelKey: "enableAutotypeShortcutPreviewVfo1",
    keywords: [
      "autotypeHeader",
      "enableAutotypeShortcutDescription",
      "settingsSearchKeywordsAutotypeVfo1",
    ],
  },
  autotypeGa: {
    page: "integrations",
    labelKey: "enableAutotypeGaShortcut",
    keywords: [
      "autotypeHeader",
      "enableAutotypeShortcutDescription",
      "settingsSearchKeywordsAutotypeVfo1",
    ],
  },
  allowScreenshots: {
    page: "advanced",
    labelKey: "allowScreenshots",
    descriptionKey: "allowScreenshotsDescVfo1",
    keywords: ["privacyHeader", "settingsSearchKeywordsScreenshotsVfo1"],
  },
  hardwareAcceleration: {
    page: "advanced",
    labelKey: "enableHardwareAcceleration",
    descriptionKey: "enableHardwareAccelerationDescVfo1",
    keywords: ["performanceHeader", "settingsSearchKeywordsHardwareAccelerationVfo1"],
  },
};

/** DOM id the host template must put on the row element for `entryId`. */
export function settingsSearchRowId(entryId: SettingsSearchEntryId): string {
  return `settings-row-${entryId}`;
}

/** Every setting row in the desktop Settings view, in page and template order. */
export const SETTINGS_SEARCH_ENTRIES: readonly SettingsSearchEntry[] =
  SETTINGS_SEARCH_ENTRY_IDS.map((id) => ({
    id,
    rowId: settingsSearchRowId(id),
    ...DEFINITIONS[id],
  }));

/**
 * Returns `entries` with the given label/description keys swapped in, for rows whose visible copy
 * depends on platform or state (e.g. "Unlock with Touch ID" on macOS).
 */
export function withSettingsSearchOverrides(
  entries: readonly SettingsSearchEntry[],
  overrides: Partial<
    Record<SettingsSearchEntryId, Partial<Pick<SettingsSearchEntry, "labelKey" | "descriptionKey">>>
  >,
): SettingsSearchEntry[] {
  return entries.map((entry) => {
    const override = overrides[entry.id];
    return override ? { ...entry, ...override } : entry;
  });
}
