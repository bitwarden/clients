import { Signal, Type } from "@angular/core";

/** The parts of a setting that depend on the platform or state. */
export interface SettingBinding {
  /** Whether the setting is shown. Defaults to `true`. */
  readonly visible?: Signal<boolean>;
  /**
   * i18n key of a label that depends on the platform or state, e.g. "Unlock with Touch ID" on
   * macOS. Replaces the declared label.
   */
  readonly labelKey?: Signal<string>;
  /** i18n key of a description that depends on the platform or state. Replaces the declared one. */
  readonly descriptionKey?: Signal<string>;
}

/** A setting in a section. The section's component renders it. */
export interface SettingDeclaration {
  /** Unique across all settings. Its DOM id is `settingElementId(id)`. */
  readonly id: string;
  /** i18n key of the setting's label. */
  readonly labelKey: string;
  /** i18n key of the setting's description. */
  readonly descriptionKey?: string;
  /**
   * Returns the setting's `SettingBinding`. Runs once, in an injection context, when Settings opens,
   * so it can `inject` services. To back one of the `SettingBinding` signals with an observable, use
   * `toSignal`; its subscription ends when Settings closes. Catch the observable's errors first,
   * since the signal re-throws them when read. Must not have side effects.
   */
  readonly setup?: () => SettingBinding;
}

/** A group of settings on a settings page, under a heading. */
export interface SettingsSection {
  readonly id: string;
  /**
   * i18n key of the heading the page draws above the section. The page hides the section, heading
   * included, when none of its settings are shown.
   */
  readonly headingKey: string;
  /** Renders the section's settings, giving each the DOM id `settingElementId(id)`. */
  readonly component: Type<unknown>;
  readonly settings: readonly SettingDeclaration[];
}

/** DOM id of a rendered setting. */
export function settingElementId(settingId: string): string {
  return `setting-${settingId}`;
}
