import { inject, Injectable } from "@angular/core";
import { combineLatest, map, Observable, shareReplay } from "rxjs";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import {
  GlobalStateProvider,
  KeyDefinition,
  VAULT_APPEARANCE,
} from "@bitwarden/common/platform/state";

export const SHOW_QUICK_FILTERS_KEY = new KeyDefinition<boolean>(
  VAULT_APPEARANCE,
  "showQuickFilters",
  {
    deserializer: (s) => s,
  },
);

export const QUICK_FILTERS_SETTING_SEEN_KEY = new KeyDefinition<boolean>(
  VAULT_APPEARANCE,
  "quickFiltersSettingSeen",
  {
    deserializer: (s) => s,
  },
);

/** Route fragment used to jump to the "Show quick filters" setting on the Appearance page. */
export const QUICK_FILTERS_SETTING_FRAGMENT = "show-quick-filters";

/**
 * Persists the "Show quick filters" appearance setting for the vault list.
 *
 * Stored globally (not per user), matching the other popup appearance settings such as
 * compact mode, width and quick copy actions.
 *
 * The design asks for the setting to sync across devices where possible. No server-synced account
 * setting exists to attach it to (per-user vault settings are local disk state as well), so it is
 * saved per browser. Revisit if a synced user setting becomes available.
 */
@Injectable({ providedIn: "root" })
export class VaultQuickFilterSettingsService {
  private state = inject(GlobalStateProvider).get(SHOW_QUICK_FILTERS_KEY);
  private seenState = inject(GlobalStateProvider).get(QUICK_FILTERS_SETTING_SEEN_KEY);
  private configService = inject(ConfigService);

  readonly available$: Observable<boolean> = this.configService
    .getFeatureFlag$(FeatureFlag.PM47721_BrowserQuickFilters)
    .pipe(shareReplay({ bufferSize: 1, refCount: true }));

  /** The stored "Show quick filters" setting, regardless of availability. Defaults to `false`. */
  readonly showQuickFilters$: Observable<boolean> = this.state.state$.pipe(
    map((state) => state ?? false),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /**
   * Whether the vault filters show as a labeled row under the search: the feature is available
   * and the setting is on. A stored `true` has no effect while the feature is unavailable.
   */
  readonly enabled$: Observable<boolean> = combineLatest([
    this.available$,
    this.showQuickFilters$,
  ]).pipe(
    map(([available, show]) => available && show),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** Whether the setting is still new to the user, until it is changed or visited. */
  readonly isNew$: Observable<boolean> = this.seenState.state$.pipe(
    map((seen) => !(seen ?? false)),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /**
   * Whether discovery berries (Settings tab, Appearance row) should show: the feature is available
   * and the setting has not been seen or changed yet.
   */
  readonly showDiscoveryBerry$: Observable<boolean> = combineLatest([
    this.available$,
    this.isNew$,
  ]).pipe(
    map(([available, isNew]) => available && isNew),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** Clears the "New" badge and highlight for the setting. */
  async markSeen(): Promise<void> {
    await this.seenState.update(() => true);
  }

  async setShowQuickFilters(value: boolean): Promise<void> {
    await this.state.update(() => value);
    await this.markSeen();
  }
}
