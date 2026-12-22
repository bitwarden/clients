import { inject, Injectable } from "@angular/core";
import { combineLatest, firstValueFrom, map, Observable, shareReplay, switchMap } from "rxjs";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { SendDeletionDatePreset } from "@bitwarden/common/tools/models/send-deletion-date-preset";
import { SendDisabledReason } from "@bitwarden/common/tools/models/send-disabled-reason";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { Send } from "@bitwarden/common/tools/send/models/domain/send";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { OrganizationId } from "@bitwarden/common/types/guid";

const ALL_SEND_TYPES: readonly SendType[] = [SendType.Text, SendType.File, SendType.Item];

/**
 * Returns the Send types allowed by every Send Controls policy that restricts types (the most
 * restrictive combination). Policies without `allowedSendTypes` don't restrict types, so all types
 * are returned when no policy restricts them. An empty list means the restrictions don't overlap.
 */
function allowedSendTypesFromPolicies(policies: Policy[] | null | undefined): SendType[] {
  const restrictions = (policies ?? [])
    .map((p) => p.data?.allowedSendTypes as SendType[] | null | undefined)
    .filter((types): types is SendType[] => types != null);
  return ALL_SEND_TYPES.filter((type) => restrictions.every((allowed) => allowed.includes(type)));
}

/**
 * Service for evaluating Send-related policy restrictions for the current user.
 */
@Injectable({
  providedIn: "root",
})
export class SendPolicyService {
  private policyService = inject(PolicyService);
  private accountService = inject(AccountService);

  private readonly activeUserId$ = this.accountService.activeAccount$.pipe(getUserId);

  /**
   * Emits `true` when the active user is prohibited from creating or editing Sends.
   * Uses both the Send Controls policy and the legacy Disable Send policy. Send is also
   * disabled when the Send Controls policies of multiple organizations allow no common Send type.
   */
  readonly disableSend$: Observable<boolean> = this.activeUserId$.pipe(
    switchMap((userId) =>
      combineLatest([
        this.policyService
          .policiesByType$(PolicyType.SendControls, userId)
          .pipe(
            map(
              (policies) =>
                (policies?.some((p) => p.data?.disableSend === true) ?? false) ||
                allowedSendTypesFromPolicies(policies).length === 0,
            ),
          ),
        this.policyService.policyAppliesToUser$(PolicyType.DisableSend, userId),
      ]).pipe(map(([sendControls, legacyDisableSend]) => sendControls || legacyDisableSend)),
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /**
   * Emits `true` when the active user is prohibited from hiding their email on Sends.
   * Uses both the Send Controls policy and the legacy Send Options policy
   */
  readonly disableHideEmail$: Observable<boolean> = this.activeUserId$.pipe(
    switchMap((userId) =>
      combineLatest([
        this.policyService
          .policiesByType$(PolicyType.SendControls, userId)
          .pipe(
            map((policies) => policies?.some((p) => p.data?.disableHideEmail === true) ?? false),
          ),
        this.policyService
          .policiesByType$(PolicyType.SendOptions, userId)
          .pipe(map((policies) => policies?.some((p) => p.data?.disableHideEmail) ?? false)),
      ]).pipe(map(([sendControls, legacySendOptions]) => sendControls || legacySendOptions)),
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly whoCanAccess$: Observable<WhoCanAccessType | null> = this.activeUserId$.pipe(
    switchMap((userId) =>
      this.policyService.policiesByType$(PolicyType.SendControls, userId).pipe(
        map((policies) => {
          const policy = policies?.find((p) => p.data?.whoCanAccess != null);
          return (policy?.data?.whoCanAccess as WhoCanAccessType) ?? null;
        }),
      ),
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /**
   * Emits `true` when a Send Controls policy requires Sends to be protected by a password or
   * email verification, so the user can't remove a Send's authentication.
   */
  readonly sendAuthRequired$: Observable<boolean> = this.whoCanAccess$.pipe(
    map((whoCanAccess) => whoCanAccess != null && whoCanAccess !== WhoCanAccessType.Any),
  );

  readonly allowedDomains$: Observable<string[] | null> = this.activeUserId$.pipe(
    switchMap((userId) =>
      this.policyService.policiesByType$(PolicyType.SendControls, userId).pipe(
        map((policies) => {
          const policy = policies?.find((p) => p.data?.allowedDomains);
          const raw = policy?.data?.allowedDomains as string;
          if (!raw) {
            return null;
          }
          return raw
            .split(",")
            .map((d: string) => d.trim().toLowerCase())
            .filter((d: string) => d.length > 0);
        }),
      ),
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  // Returns whatever deletion date preset is mandated by policy and the ID of the organization whose policy set it
  readonly deletionDatePolicyInfo$: Observable<{
    deletionHours: SendDeletionDatePreset | null;
    orgId: OrganizationId | null;
  } | null> = this.activeUserId$.pipe(
    switchMap((userId) =>
      this.policyService.policiesByType$(PolicyType.SendControls, userId).pipe(
        map((policies) => {
          const policy = policies?.find((p) => p.data?.deletionHours != null);
          const deletionHours = (policy?.data?.deletionHours as SendDeletionDatePreset) ?? null;
          const orgId = policy?.organizationId ?? null;
          return { deletionHours, orgId };
        }),
      ),
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /**
   * Emits the SendTypes that are allowed by policy.
   *
   * When the user is subject to Send Controls policies from multiple organizations, the most
   * restrictive combination applies: only types allowed by every restricting policy are emitted.
   * Policies that don't specify `allowedSendTypes` don't restrict types. If no policy restricts
   * types, all types are allowed. If the restricting policies have no type in common, an empty
   * list is emitted and {@link disableSend$} emits `true`.
   */
  readonly allowedSendTypes$: Observable<SendType[]> = this.activeUserId$.pipe(
    switchMap((userId) =>
      this.policyService
        .policiesByType$(PolicyType.SendControls, userId)
        .pipe(map((policies) => allowedSendTypesFromPolicies(policies))),
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /**
   * Emits `true` when the active user may create a Send of the given type: Send is not disabled by
   * policy and the type is among {@link allowedSendTypes$}.
   */
  canCreateSend$(type: SendType): Observable<boolean> {
    return combineLatest([this.disableSend$, this.allowedSendTypes$]).pipe(
      map(([disableSend, allowedSendTypes]) => !disableSend && allowedSendTypes.includes(type)),
    );
  }

  async sendDisabledReason(send: SendView | Send) {
    if (!send.disabled) {
      return SendDisabledReason.None;
    }
    const allowedSendTypes = await firstValueFrom(this.allowedSendTypes$);
    if (allowedSendTypes && !allowedSendTypes.includes(send.type)) {
      return SendDisabledReason.RestrictedType;
    }
    return SendDisabledReason.Other;
  }
}
