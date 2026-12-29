import { Signal, Type } from "@angular/core";

/** A setting in a section, as search finds it. The section's component renders it. */
export interface SettingDeclaration {
  /** Unique across all settings. Its DOM id is `settingElementId(id)`. */
  readonly id: string;
  /** i18n key of the setting's label. */
  readonly labelKey: string;
  /** i18n key of the setting's description. */
  readonly descriptionKey?: string;
  /** i18n keys of extra search terms: alternate labels and localized synonyms. */
  readonly keywords?: readonly string[];
}

/** Overrides of a setting's declared fields that depend on the platform or state. */
export interface SettingOverrides {
  /** Whether the setting is shown. Defaults to `true`. */
  readonly visible?: Signal<boolean>;
  /** Replaces the declared label, e.g. with "Unlock with Touch ID" on macOS. */
  readonly labelKey?: Signal<SettingDeclaration["labelKey"]>;
  /** Replaces the declared description. */
  readonly descriptionKey?: Signal<NonNullable<SettingDeclaration["descriptionKey"]>>;
}

/** A section's settings, keyed by setting id. */
export type SettingDeclarations = Readonly<Record<string, SettingDeclaration>>;

/** A group of settings on a settings page, under a heading. Define one with `settingsSection`. */
export interface SettingsSection<TSettings extends SettingDeclarations = SettingDeclarations> {
  readonly id: string;
  /**
   * i18n key of the heading the page draws above the section; also a search term for its settings.
   * The page hides the section, heading included, when none of its settings are shown.
   */
  readonly headingKey: string;
  /** Renders the section's settings, giving each the DOM id `settingElementId(id)`. */
  readonly component: Type<unknown>;
  readonly settings: TSettings;
  /**
   * Returns the `SettingOverrides` of the section's settings, keyed like `settings`. Runs once, in
   * an injection context, when Settings opens, so it can `inject` services. To back one of the
   * `SettingOverrides` signals with an observable, use `toSignal`; its subscription ends when
   * Settings closes. Catch the observable's errors first, since the signal re-throws them when
   * read. Must not have side effects. Inject `SettingsSearchRefresh` to re-read state that has no
   * observable when the user starts a search or the section's component changes it.
   */
  readonly setup?: () => { readonly [K in keyof TSettings]?: SettingOverrides };
}

/**
 * Defines a settings section. Rejects a `setup` that overrides a key missing from `settings`, so
 * use plain property names there, not computed ones.
 */
export function settingsSection<
  TSettings extends SettingDeclarations,
  TOverrides extends {
    readonly [K in keyof TOverrides]: K extends keyof TSettings ? SettingOverrides : never;
  },
>(
  section: Omit<SettingsSection<TSettings>, "setup"> & { readonly setup?: () => TOverrides },
): SettingsSection {
  return section;
}

/** DOM id of a rendered setting, which search scrolls to and focuses. */
export function settingElementId(settingId: string): string {
  return `setting-${settingId}`;
}
