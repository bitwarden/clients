import { Signal, Type } from "@angular/core";

/** What the framework needs to know about a setting while Settings is open. */
export interface SettingBinding {
  /** Whether the setting's row is shown. Shown when omitted. */
  readonly visible?: Signal<boolean>;
  /**
   * i18n key of a label that depends on the platform or state, e.g. "Unlock with Touch ID" on
   * macOS. Replaces the declared label.
   */
  readonly labelKey?: Signal<string>;
  /** i18n key of a description that depends on the platform or state. Replaces the declared one. */
  readonly descriptionKey?: Signal<string>;
}

/** A setting in a section, as search finds it. The section's component renders it. */
export interface SettingDeclaration {
  /** Unique across all settings. The row's DOM id is `settingsRowId(id)`. */
  readonly id: string;
  /** i18n key of the row's label. */
  readonly labelKey: string;
  /** i18n key of the row's description. */
  readonly descriptionKey?: string;
  /** i18n keys of extra search terms: alternate labels and localized synonyms. */
  readonly keywords?: readonly string[];
}

/** A card on a settings page. */
export interface SettingsSection {
  readonly id: string;
  /**
   * i18n key of the heading the page draws above the section; also a search term for its settings.
   * The page hides the section, heading included, when none of its settings are shown.
   */
  readonly headingKey: string;
  /** Renders the section's card, giving each setting's row the id `settingsRowId(id)`. */
  readonly component: Type<unknown>;
  readonly settings: readonly SettingDeclaration[];
  /**
   * Returns the bindings of the section's settings by id. Runs once in the Settings view's
   * injection context, so `toSignal` subscriptions end when Settings closes. Must not have side
   * effects, and must catch errors before `toSignal`, since a signal re-throws them when read.
   * Inject `SettingsSearchRefresh` to re-read state that has no observable when the user starts a
   * search.
   */
  readonly setup?: () => Readonly<Record<string, SettingBinding>>;
}

/** DOM id of a setting's row, which search scrolls to and focuses. */
export function settingsRowId(settingId: string): string {
  return `settings-row-${settingId}`;
}
