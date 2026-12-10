import { combineLatest, distinctUntilChanged, map, Observable } from "rxjs";

import { FeatureFlag } from "../../enums/feature-flag.enum";
import { ConfigService } from "../../platform/abstractions/config/config.service";
import { UserId } from "../../types/guid";
import { AutotypeFeatureFlagState } from "../enums/autotype-feature-flag-state.enum";

// Combines all Autotype feature flags into a single observable so the feature flags
// are only subscribed to in one location.
function autotypeFeatureFlags$(configService: ConfigService): Observable<[boolean, boolean]> {
  return combineLatest([
    configService.getFeatureFlag$(FeatureFlag.WindowsDesktopAutotype), // mvp
    configService.getFeatureFlag$(FeatureFlag.WindowsDesktopAutotypeGA), // ga
  ]);
}

// Resolves the MVP and GA flag values into a single state. Both flags on resolves to `Off`.
function resolveAutotypeFeatureFlagState([mvpEnabled, gaEnabled]: [
  boolean,
  boolean,
]): AutotypeFeatureFlagState {
  if (mvpEnabled && !gaEnabled) {
    return AutotypeFeatureFlagState.Mvp;
  }
  if (!mvpEnabled && gaEnabled) {
    return AutotypeFeatureFlagState.Ga;
  }
  return AutotypeFeatureFlagState.Off;
}

/**
 * Emits the AutotypeFeatureFlagState enum based on the resolution of all possible Autotype
 * feature flag values. Both flags on resolves to `Off`.
 *
 * Consumers that only care "is any Autotype implementation available" should compare
 * `state !== AutotypeFeatureFlagState.Off`. Consumers coupled to one specific implementation
 * (e.g. an MVP-only settings control, or the MVP-only org default-enable policy) should compare
 * against that exact member instead.
 */
export function autotypeFeatureFlagState$(
  configService: ConfigService,
): Observable<AutotypeFeatureFlagState> {
  return autotypeFeatureFlags$(configService).pipe(
    map(resolveAutotypeFeatureFlagState),
    // Consumers feed this into a switchMap chain or a signal.set(), so suppressing
    // no-op re-emissions avoids restarting downstream subscriptions or triggering
    // unnecessary change detection.
    distinctUntilChanged(),
  );
}

/**
 * Emits the AutotypeFeatureFlagState enum for the given user, resolved the same way as
 * {@link autotypeFeatureFlagState$}.
 *
 * Reads the user's cached server config, so the result always belongs to that user, even
 * while another account is active. It never fetches; the flags read as off until the user's
 * config has been fetched.
 */
export function autotypeFeatureFlagStateForUser$(
  configService: ConfigService,
  userId: UserId,
): Observable<AutotypeFeatureFlagState> {
  return combineLatest([
    configService.userCachedFeatureFlag$(FeatureFlag.WindowsDesktopAutotype, userId), // mvp
    configService.userCachedFeatureFlag$(FeatureFlag.WindowsDesktopAutotypeGA, userId), // ga
  ]).pipe(map(resolveAutotypeFeatureFlagState), distinctUntilChanged());
}
