import { Injectable } from "@angular/core";
import { Observable, of } from "rxjs";
import { distinctUntilChanged, map, switchMap } from "rxjs/operators";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { AutotypeFeatureFlagState } from "@bitwarden/common/desktop-native/enums/autotype-feature-flag-state.enum";
import {
  alwaysAskBeforeFillingEnabled,
  AutotypeGaPolicyData,
  AutotypeShortcutOption,
  isAutotypeGaShortcut,
} from "@bitwarden/common/desktop-native/models/autotype-ga-policy.data";
import { autotypeFeatureFlagStateForUser$ } from "@bitwarden/common/desktop-native/services/autotype-feature-flags";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { UserId } from "@bitwarden/common/types/guid";

/**
 * Reads the Autotype GA policy for a given user. Every method takes the user ID, so its result
 * always belongs to that user, even while another account is active.
 */
@Injectable({ providedIn: "root" })
export class DesktopAutotypeGaPolicyService {
  constructor(
    private readonly authService: AuthService,
    private readonly policyService: PolicyService,
    private readonly configService: ConfigService,
  ) {}

  /** Emits `true` while the Autotype GA policy applies to the given user, otherwise `null`. */
  autotypeGaDefaultSettingFor$(userId: UserId): Observable<boolean | null> {
    return this.whenGaAndUnlocked$(userId, () =>
      this.policyService.policyAppliesToUser$(PolicyType.AutotypeGaPolicy, userId).pipe(
        map((applies) => (applies ? true : null)),
        distinctUntilChanged(),
      ),
    );
  }

  /** Emits `true` while the given user's Autotype GA policy requires asking before filling. */
  autotypeGaAlwaysAskBeforeFillingFor$(userId: UserId): Observable<boolean> {
    return this.whenGaAndUnlocked$(userId, () =>
      this.policyService.policiesByType$(PolicyType.AutotypeGaPolicy, userId).pipe(
        map((policies) => this.alwaysAskBeforeFillingFromPolicies(policies)),
        distinctUntilChanged(),
      ),
    ).pipe(map((enforced) => enforced ?? false));
  }

  /** The custom shortcut from the given user's Autotype GA policy, or `null` when there is none. */
  autotypeGaDefaultKeyboardShortcutFor$(userId: UserId): Observable<string[] | null> {
    return this.whenGaAndUnlocked$(userId, () =>
      this.policyService.policiesByType$(PolicyType.AutotypeGaPolicy, userId).pipe(
        map((policies) => this.shortcutFromPolicies(policies)),
        distinctUntilChanged((a, b) => a?.join("+") === b?.join("+")),
      ),
    );
  }

  private alwaysAskBeforeFillingFromPolicies(policies: Policy[]): boolean {
    return policies.some((policy) => policy.enabled && alwaysAskBeforeFillingEnabled(policy.data));
  }

  /** Lowest organization id. Default and invalid shortcuts are skipped, so sync order does not matter. */
  private shortcutFromPolicies(policies: Policy[]): string[] | null {
    return (
      policies
        .filter((policy) => policy.enabled)
        .sort((a, b) => a.organizationId.localeCompare(b.organizationId))
        .map((policy) => this.shortcutFromPolicy(policy.data))
        .find((shortcut) => shortcut != null) ?? null
    );
  }

  private shortcutFromPolicy(data: Partial<AutotypeGaPolicyData> | undefined): string[] | null {
    const keys = data?.defaultKeyboardShortcut;
    return data?.shortcutOption === AutotypeShortcutOption.Custom && isAutotypeGaShortcut(keys)
      ? keys
      : null;
  }

  /**
   * Emits the given user's policy value while that user's GA flag is on and their vault is
   * unlocked, otherwise `null`.
   */
  private whenGaAndUnlocked$<T>(
    userId: UserId,
    userPolicy$: () => Observable<T | null>,
  ): Observable<T | null> {
    return autotypeFeatureFlagStateForUser$(this.configService, userId).pipe(
      switchMap((autotypeFeatureFlagState) => {
        if (autotypeFeatureFlagState !== AutotypeFeatureFlagState.Ga) {
          return of(null);
        }

        return this.authService.authStatusFor$(userId).pipe(
          map((status) => status === AuthenticationStatus.Unlocked),
          distinctUntilChanged(),
          switchMap((unlocked) => (unlocked ? userPolicy$() : of(null))),
        );
      }),
    );
  }
}
