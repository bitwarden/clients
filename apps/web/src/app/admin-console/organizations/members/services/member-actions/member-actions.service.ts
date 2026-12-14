import { inject, Injectable, signal, WritableSignal } from "@angular/core";
import {
  catchError,
  concatMap,
  defer,
  finalize,
  firstValueFrom,
  from,
  lastValueFrom,
  map,
  MonoTypeOperatorFunction,
  Observable,
  of,
  reduce,
  switchMap,
  take,
  tap,
  throwError,
} from "rxjs";

import {
  OrganizationUserApiService,
  OrganizationUserBulkResponse,
  OrganizationUserInviteRequest,
  OrganizationUserService,
} from "@bitwarden/admin-console/common";
import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationManagementPreferencesService } from "@bitwarden/common/admin-console/abstractions/organization-management-preferences/organization-management-preferences.service";
import { OrganizationUserType } from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { assertNonNullish } from "@bitwarden/common/auth/utils";
import { OrganizationMetadataServiceAbstraction } from "@bitwarden/common/billing/abstractions/organization-metadata.service.abstraction";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { ListResponse } from "@bitwarden/common/models/response/list.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  asUuid,
  SdkService,
  uuidAsString,
} from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";
// eslint-disable-next-line no-restricted-imports
import { LegacyCompatKeyService } from "@bitwarden/legacy-crypto";
import {
  AccountRecoveryEnrollmentVerification,
  AccountRecoveryMemberClient,
  CryptoIdentityClient,
  Fingerprint,
  MemberFingerprint,
  OrganizationId as SdkOrganizationId,
  OrganizationUserBulkResponse as SdkOrganizationUserBulkResponse,
  OrganizationUserId,
  OrganizationUsersManagementClient,
  OrganizationUserStatusType,
} from "@bitwarden/sdk-internal";
import { ProviderUser } from "@bitwarden/web-vault/app/admin-console/common/people-table-data-source";

import { OrganizationUserView } from "../../../core/views/organization-user.view";
import { UserConfirmComponent } from "../../../manage/user-confirm.component";
import { MemberDialogManagerService } from "../member-dialog-manager/member-dialog-manager.service";

import {
  BulkActionResult,
  ConfirmKey,
  ConfirmKeys,
  MemberActionResult,
  OrganizationUserBulkResult,
  REQUESTS_PER_BATCH,
} from "./member-actions.types";

// Provided in root so that EditMemberDialogComponent can resolve it. DialogService parents a
// dialog's injector to the environment injector DialogService itself was created in, so dialogs
// opened via the root-provided MemberDialogManagerService resolve against root — a module-scoped
// provider is never in that chain.
@Injectable({ providedIn: "root" })
export class MemberActionsService {
  private organizationUserApiService = inject(OrganizationUserApiService);
  private organizationUserService = inject(OrganizationUserService);
  private organizationMetadataService = inject(OrganizationMetadataServiceAbstraction);
  private apiService = inject(ApiService);
  private dialogService = inject(DialogService);
  private legacyCompatKeyService = inject(LegacyCompatKeyService);
  private logService = inject(LogService);
  private orgManagementPrefs = inject(OrganizationManagementPreferencesService);
  private userNamePipe = inject(UserNamePipe);
  private memberDialogManager = inject(MemberDialogManagerService);
  private accountService = inject(AccountService);
  private sdkService = inject(SdkService);
  private i18nService = inject(I18nService);

  readonly isProcessing = signal(false);

  private startProcessing(length?: number): void {
    this.isProcessing.set(true);
    if (length != null && length > REQUESTS_PER_BATCH) {
      this.memberDialogManager
        .openBulkProgressDialog(this.progressCount, length)
        .closed.pipe(take(1))
        .subscribe(() => {
          this.progressCount.set(0);
        });
    }
  }

  private endProcessing(): void {
    this.isProcessing.set(false);
  }

  private readonly progressCount: WritableSignal<number> = signal(0);

  async invite(
    organizationId: OrganizationId,
    request: OrganizationUserInviteRequest,
  ): Promise<MemberActionResult> {
    this.startProcessing();
    try {
      await this.organizationUserApiService.postOrganizationUserInvite(organizationId, request);
      return { success: true };
    } catch (error) {
      return { success: false, error: this.errorMessage(error) };
    } finally {
      this.endProcessing();
    }
  }

  async removeUser(organization: Organization, userId: string): Promise<MemberActionResult> {
    this.startProcessing();
    try {
      await this.organizationUserApiService.removeOrganizationUser(organization.id, userId);
      this.organizationMetadataService.refreshMetadataCache();
      return { success: true };
    } catch (error) {
      return { success: false, error: this.errorMessage(error) };
    } finally {
      this.endProcessing();
    }
  }

  async revokeUser(organization: Organization, userId: string): Promise<MemberActionResult> {
    this.startProcessing();
    try {
      await this.organizationUserApiService.revokeOrganizationUser(organization.id, userId);
      this.organizationMetadataService.refreshMetadataCache();
      return { success: true };
    } catch (error) {
      return { success: false, error: this.errorMessage(error) };
    } finally {
      this.endProcessing();
    }
  }

  async restoreUser(organization: Organization, userId: string): Promise<MemberActionResult> {
    this.startProcessing();
    try {
      await firstValueFrom(this.organizationUserService.restoreUser(organization, userId));

      this.organizationMetadataService.refreshMetadataCache();
      return { success: true };
    } catch (error) {
      return { success: false, error: this.errorMessage(error) };
    } finally {
      this.endProcessing();
    }
  }

  async deleteUser(organization: Organization, userId: string): Promise<MemberActionResult> {
    this.startProcessing();
    try {
      await this.organizationUserApiService.deleteOrganizationUser(organization.id, userId);
      this.organizationMetadataService.refreshMetadataCache();
      return { success: true };
    } catch (error) {
      return { success: false, error: this.errorMessage(error) };
    } finally {
      this.endProcessing();
    }
  }

  reinviteUser(organization: Organization, userId: string): Observable<MemberActionResult> {
    return this.withMembersManagementClient$((client) =>
      client.reinvite(
        asUuid<SdkOrganizationId>(organization.id),
        asUuid<OrganizationUserId>(userId),
      ),
    ).pipe(
      map((): MemberActionResult => ({ success: true })),
      catchError((error: unknown) =>
        of<MemberActionResult>({ success: false, error: this.sdkErrorMessage(error) }),
      ),
      this.trackProcessing(),
    );
  }

  sendInvite(organization: Organization, userId: string): Observable<MemberActionResult> {
    return this.bulkSendInvite(organization, [userId]).pipe(
      map((result): MemberActionResult => {
        const failure = result.failed[0];
        return failure ? { success: false, error: failure.error } : { success: true };
      }),
    );
  }

  /**
   * Promotes staged members to invited. The endpoint skips members that are no longer staged and reports
   * them per row, so a stale selection degrades to a partial send. A seat expansion failure still fails
   * the whole call, because seats are reserved once for the entire set.
   */
  bulkSendInvite(organization: Organization, userIds: string[]): Observable<BulkActionResult> {
    return this.withMembersManagementClient$((client) =>
      client.send_staged_invites(
        asUuid<SdkOrganizationId>(organization.id),
        userIds.map((id) => asUuid<OrganizationUserId>(id)),
      ),
    ).pipe(
      map((rows) => partitionResults(rows.map(toBulkResult))),
      tap((result) => {
        if (result.successful.length > 0) {
          this.organizationMetadataService.refreshMetadataCache();
        }
      }),
      catchError((error: unknown) => of(this.failAll(userIds, error))),
      this.trackProcessing(),
    );
  }

  /**
   * Gives the members access to Secrets Manager in one request. The server reports each member's
   * outcome, so a member who already has access fails on its own row. A request rejected as a
   * whole, such as one that runs out of Secrets Manager seats, fails every member.
   */
  bulkEnableSecretsManager(
    organization: Organization,
    userIds: string[],
  ): Observable<BulkActionResult> {
    return this.bulkEnableProduct(userIds, (client) =>
      client.bulk_enable_secrets_manager(
        asUuid<SdkOrganizationId>(organization.id),
        userIds.map((id) => asUuid<OrganizationUserId>(id)),
      ),
    );
  }

  /** Gives the members access to Privileged Controls, as {@link bulkEnableSecretsManager} does. */
  bulkEnablePam(organization: Organization, userIds: string[]): Observable<BulkActionResult> {
    return this.bulkEnableProduct(userIds, (client) =>
      client.bulk_enable_pam(
        asUuid<SdkOrganizationId>(organization.id),
        userIds.map((id) => asUuid<OrganizationUserId>(id)),
      ),
    );
  }

  /** Refreshes the metadata after any success, since adding members to a product can use seats. */
  private bulkEnableProduct(
    userIds: string[],
    operation: (
      client: OrganizationUsersManagementClient,
    ) => Promise<SdkOrganizationUserBulkResponse[]>,
  ): Observable<BulkActionResult> {
    return this.withMembersManagementClient$(operation).pipe(
      map((rows) => partitionResults(rows.map(toBulkResult))),
      tap((result) => {
        if (result.successful.length > 0) {
          this.organizationMetadataService.refreshMetadataCache();
        }
      }),
      catchError((error: unknown) => of(this.failAll(userIds, error))),
      this.trackProcessing(),
    );
  }

  /**
   * Restores revoked members in one request. The server reports each member's outcome, so a member
   * it skipped (for example, one who breaks the single organization policy) fails on its own row.
   * A request rejected as a whole, such as one that hits the seat limit, fails every member.
   */
  bulkRestore(organization: Organization, userIds: string[]): Observable<BulkActionResult> {
    return this.organizationUserService.bulkRestoreUsers(organization, userIds).pipe(
      take(1),
      map((response) =>
        partitionResults(response.data.map((row) => ({ id: row.id, error: row.error }))),
      ),
      tap((result) => {
        if (result.successful.length > 0) {
          this.organizationMetadataService.refreshMetadataCache();
        }
      }),
      catchError((error: unknown) => of(this.failAll(userIds, error))),
      this.trackProcessing(),
    );
  }

  /**
   * Revokes the members in one request (`PUT revoke`). The admin's own id is never sent, so the
   * admin gets no result row. The server reports each member's outcome; a request rejected as a
   * whole fails every member sent.
   */
  bulkRevoke(
    organization: Organization,
    members: OrganizationUserView[],
  ): Observable<BulkActionResult> {
    return this.bulkOrganizationUserAction(organization, members, (ids) =>
      this.organizationUserApiService.revokeManyOrganizationUsers(organization.id, ids),
    );
  }

  /**
   * Removes the members from the organization in one request (`DELETE users`). The admin's own
   * id is never sent, so the admin gets no result row. The server reports each member's outcome; a
   * request rejected as a whole fails every member sent.
   */
  bulkRemove(
    organization: Organization,
    members: OrganizationUserView[],
  ): Observable<BulkActionResult> {
    return this.bulkOrganizationUserAction(organization, members, (ids) =>
      this.organizationUserApiService.removeManyOrganizationUsers(organization.id, ids),
    );
  }

  /**
   * Deletes the members' accounts in one request (`DELETE users/delete-account`). The admin's own
   * id is never sent, so the admin gets no result row. The server reports each member's outcome; a
   * request rejected as a whole fails every member sent.
   */
  bulkDelete(
    organization: Organization,
    members: OrganizationUserView[],
  ): Observable<BulkActionResult> {
    return this.bulkOrganizationUserAction(organization, members, (ids) =>
      this.organizationUserApiService.deleteManyOrganizationUsers(organization.id, ids),
    );
  }

  /**
   * Sends every member except the admin themselves, since the server rejects acting on your own
   * account, then partitions the per-member rows.
   */
  private bulkOrganizationUserAction(
    organization: Organization,
    members: OrganizationUserView[],
    send: (ids: string[]) => Promise<ListResponse<OrganizationUserBulkResponse>>,
  ): Observable<BulkActionResult> {
    const ids = members.filter((member) => !member.isSelf(organization)).map((member) => member.id);
    return defer(() => send(ids)).pipe(
      map((response) =>
        partitionResults(response.data.map((row) => ({ id: row.id, error: row.error }))),
      ),
      tap((result) => {
        if (result.successful.length > 0) {
          this.organizationMetadataService.refreshMetadataCache();
        }
      }),
      catchError((error: unknown) => of(this.failAll(ids, error))),
      this.trackProcessing(),
    );
  }

  /**
   * Confirms the member, wrapping the org key to their key. The SDK refuses if that key no longer
   * matches `memberFingerprint`, the fingerprint from {@link getFingerprintForConfirm}.
   */
  async confirmUser(
    user: OrganizationUserView,
    memberFingerprint: MemberFingerprint,
    organization: Organization,
  ): Promise<MemberActionResult> {
    this.startProcessing();
    try {
      const [memberKey] = await this.wrapOrgKey(organization, [memberFingerprint]);
      await firstValueFrom(
        this.organizationUserService.confirmUser(organization, user.id, memberKey.key),
      );
      return { success: true };
    } catch (error) {
      return { success: false, error: this.sdkErrorMessage(error) };
    } finally {
      this.endProcessing();
    }
  }

  /**
   * The fingerprint of the organization's public key, for the member to verify before they enroll
   * in account recovery.
   *
   * Errors are thrown rather than returned as a {@link MemberActionResult}: there is no phrase
   * to show the member if this fails, and enrollment must not continue without one.
   */
  async getAccountRecoveryFingerprint(organizationId: OrganizationId): Promise<Fingerprint> {
    return await firstValueFrom(
      this.withCryptoIdentityClient$((client) =>
        client.organization_fingerprint(asUuid<SdkOrganizationId>(organizationId)),
      ),
    );
  }

  /**
   * Fetches the members' fingerprints from the SDK, for the admin to verify before
   * {@link bulkConfirm}. A member without a public key is returned in `withoutKey` as "No public
   * key available". If the fingerprints can't be fetched at all, every member is returned in
   * `withoutKey` with the error.
   */
  getConfirmKeys(organization: Organization, members: { id: string }[]): Observable<ConfirmKeys> {
    return defer(() => this.loadConfirmKeys(organization, members)).pipe(
      catchError((error: unknown) =>
        of<ConfirmKeys>({
          withKey: [],
          withoutKey: this.failAll(
            members.map((member) => member.id),
            error,
          ).failed,
        }),
      ),
      this.trackProcessing(),
    );
  }

  /**
   * Encapsulates the member's user key to the organization's public key and posts the enrollment.
   *
   * `fingerprint` is the one the member confirmed, from {@link getAccountRecoveryFingerprint}. The
   * SDK re-derives it from the key it is about to encapsulate to and refuses if they differ, so a
   * key swapped between the two calls cannot be enrolled against.
   */
  async enrollInAccountRecovery(
    organizationId: OrganizationId,
    verification: AccountRecoveryEnrollmentVerification,
    fingerprint: Fingerprint,
  ): Promise<MemberActionResult> {
    try {
      await firstValueFrom(
        this.withAccountRecoveryMemberClient$((client) =>
          client.enroll_in_account_recovery(
            asUuid<SdkOrganizationId>(organizationId),
            verification,
            { manuallyTrusted: { fingerprint } },
          ),
        ),
      );
      return { success: true };
    } catch (error) {
      return { success: false, error: this.sdkErrorMessage(error) };
    }
  }

  /**
   * Clears the account recovery key the organization holds for the member, leaving it unable to
   * reset their master password.
   *
   * Unlike {@link enrollInAccountRecovery} this takes no verification: the request only ever
   * removes the caller's own key, and the access token the request is authenticated with already
   * identifies them.
   */
  async withdrawFromAccountRecovery(organizationId: OrganizationId): Promise<MemberActionResult> {
    try {
      await firstValueFrom(
        this.withAccountRecoveryMemberClient$((client) =>
          client.withdraw_from_account_recovery(asUuid<SdkOrganizationId>(organizationId)),
        ),
      );
      return { success: true };
    } catch (error) {
      return { success: false, error: this.sdkErrorMessage(error) };
    }
  }

  /**
   * Confirms the members in one request. The SDK wraps the org key to each member's key and refuses
   * if any key no longer matches the fingerprint the admin verified. The request also carries the
   * encrypted default collection name. If any wrap fails, nothing is sent and every member fails.
   */
  bulkConfirm(organization: Organization, withKey: ConfirmKey[]): Observable<BulkActionResult> {
    if (withKey.length === 0) {
      return of(new BulkActionResult());
    }

    const ids = withKey.map((entry) => entry.id);
    const members = withKey.map((entry) => entry.memberFingerprint);
    return defer(() => this.wrapOrgKey(organization, members)).pipe(
      catchError((error: unknown) => {
        this.logService.error(`Bulk confirm: couldn't wrap the organization key. ${error}`);
        return throwError(() => this.i18nService.t("unexpectedError"));
      }),
      concatMap((userIdsWithKeys) =>
        this.organizationUserService.bulkConfirmUsers(organization, userIdsWithKeys),
      ),
      take(1),
      map((response) =>
        partitionResults(response.data.map((row) => ({ id: row.id, error: row.error }))),
      ),
      catchError((error: unknown) => of(this.failAll(ids, error))),
      this.trackProcessing(),
    );
  }

  private async loadConfirmKeys(
    organization: Organization,
    members: { id: string }[],
  ): Promise<ConfirmKeys> {
    const fingerprints = await this.getMemberFingerprints(
      organization,
      members.map((member) => member.id),
    );

    const result: ConfirmKeys = { withKey: [], withoutKey: [] };
    for (const member of members) {
      const memberFingerprint = fingerprints.get(member.id);
      if (memberFingerprint == null) {
        result.withoutKey.push({
          id: member.id,
          error: this.i18nService.t("noPublicKeyAvailable"),
        });
        continue;
      }

      result.withKey.push({
        id: member.id,
        fingerprint: memberFingerprint.fingerprint.fingerprintText,
        memberFingerprint,
      });
    }
    return result;
  }

  /** The SDK-made fingerprints of the members who have a public key, keyed by organization user id. */
  private async getMemberFingerprints(
    organization: Organization,
    ids: string[],
  ): Promise<Map<string, MemberFingerprint>> {
    const fingerprints = await firstValueFrom(
      this.withMembersManagementClient$((client) =>
        client.get_member_fingerprints(
          asUuid<SdkOrganizationId>(organization.id),
          ids.map((id) => asUuid<OrganizationUserId>(id)),
        ),
      ),
    );
    return new Map(fingerprints.map((entry) => [uuidAsString(entry.organizationUserId), entry]));
  }

  /**
   * Has the SDK wrap the org key to each member's key. Throws if any key no longer matches its
   * fingerprint.
   */
  private async wrapOrgKey(
    organization: Organization,
    members: MemberFingerprint[],
  ): Promise<{ id: string; key: string }[]> {
    const memberKeys = await firstValueFrom(
      this.withMembersManagementClient$((client) =>
        client.wrap_organization_key(asUuid<SdkOrganizationId>(organization.id), members),
      ),
    );
    return memberKeys.map((entry) => ({
      id: uuidAsString(entry.organizationUserId),
      key: entry.key,
    }));
  }

  /**
   * Resends invites in batches of {@link REQUESTS_PER_BATCH}, showing the progress dialog past one
   * batch. A batch that fails as a whole fails only its own members; the rest still run.
   *
   * @param options.offerRetry - Whether to offer the v1 retry dialog when members fail. The v2 bulk
   * actions bar reports failures in its own dialog instead.
   */
  bulkReinvite(
    organization: Organization,
    users: OrganizationUserView[],
    { offerRetry = true }: { offerRetry?: boolean } = {},
  ): Observable<BulkActionResult> {
    return this.processBatched$(users, REQUESTS_PER_BATCH, (userBatch) =>
      this.withMembersManagementClient$((client) =>
        client.bulk_reinvite(
          asUuid<SdkOrganizationId>(organization.id),
          userBatch.map((u) => asUuid<OrganizationUserId>(u.id)),
        ),
      ).pipe(map((rows) => rows.map(toBulkResult))),
    ).pipe(
      concatMap((result) =>
        offerRetry && result.failed.length > 0
          ? this.offerResend(organization, users, result)
          : of(result),
      ),
      catchError((error: unknown) =>
        of(
          this.failAll(
            users.map((user) => user.id),
            error,
          ),
        ),
      ),
      this.trackProcessing(users.length),
    );
  }

  /**
   * Lets the admin retry the failed members. Members that were retried are reported with their
   * retry outcome, so the result reflects every invite that was sent.
   */
  private offerResend(
    organization: Organization,
    users: OrganizationUserView[],
    result: BulkActionResult,
  ): Observable<BulkActionResult> {
    return this.memberDialogManager.openBulkReinviteFailureDialog(organization, users, result).pipe(
      take(1),
      concatMap((resendUsers) => {
        if (resendUsers.length === 0) {
          return of(result);
        }

        const retriedIds = new Set<string>(resendUsers.map((u) => u.id));
        return this.bulkReinvite(organization, resendUsers).pipe(
          map((retry): BulkActionResult => ({
            successful: [...result.successful, ...retry.successful],
            failed: [...result.failed.filter((f) => !retriedIds.has(f.id)), ...retry.failed],
          })),
        );
      }),
    );
  }

  allowResetPassword(
    orgUser: OrganizationUserView,
    organization: Organization,
    resetPasswordEnabled: boolean,
  ): boolean {
    let callingUserHasPermission = false;

    switch (organization.type) {
      case OrganizationUserType.Owner:
        callingUserHasPermission = true;
        break;
      case OrganizationUserType.Admin:
        callingUserHasPermission = orgUser.type !== OrganizationUserType.Owner;
        break;
      case OrganizationUserType.Custom:
        callingUserHasPermission =
          orgUser.type !== OrganizationUserType.Owner &&
          orgUser.type !== OrganizationUserType.Admin;
        break;
    }

    const statusAllowed =
      orgUser.status === OrganizationUserStatusType.Confirmed ||
      orgUser.status === OrganizationUserStatusType.Revoked ||
      orgUser.status === OrganizationUserStatusType.Accepted;

    return (
      organization.canManageUsersPassword &&
      callingUserHasPermission &&
      organization.useResetPassword &&
      organization.hasPublicAndPrivateKeys &&
      orgUser.resetPasswordEnrolled &&
      resetPasswordEnabled &&
      statusAllowed
    );
  }

  /**
   * Processes users in sequential batches and aggregates the outcomes.
   * @param users - Users to process
   * @param batchSize - Number of users per batch
   * @param processBatch - Processes a single batch and emits the outcome for each of its members
   * @returns Aggregated bulk action result
   */
  private processBatched$(
    users: OrganizationUserView[],
    batchSize: number,
    processBatch: (batch: OrganizationUserView[]) => Observable<OrganizationUserBulkResult[]>,
  ): Observable<BulkActionResult> {
    const batches = Array.from({ length: Math.ceil(users.length / batchSize) }, (_, i) =>
      users.slice(i * batchSize, (i + 1) * batchSize),
    );

    return from(batches).pipe(
      concatMap((batch) =>
        processBatch(batch).pipe(
          take(1),
          map((results) => partitionResults(results)),
          catchError((error: unknown) =>
            of(
              this.failAll(
                batch.map((user) => user.id),
                error,
              ),
            ),
          ),
          tap(() => this.progressCount.update((value) => value + batch.length)),
        ),
      ),
      reduce(
        (all, batchResult) => ({
          successful: [...all.successful, ...batchResult.successful],
          failed: [...all.failed, ...batchResult.failed],
        }),
        new BulkActionResult(),
      ),
    );
  }

  /**
   * Runs an operation against the active user's organization users management SDK client, holding
   * the client only for the duration of the operation. Keep this private.
   */
  private withMembersManagementClient$<T>(
    operation: (client: OrganizationUsersManagementClient) => Promise<T>,
  ): Observable<T> {
    return this.accountService.activeAccount$.pipe(
      getUserId,
      take(1),
      switchMap((userId) => this.sdkService.userClient$(userId)),
      concatMap(async (sdk) => {
        using ref = sdk.take();
        return await operation(ref.value.organization_users_management());
      }),
    );
  }

  /**
   * Runs an operation against the active user's account recovery member SDK client, holding the
   * client only for the duration of the operation. Keep this private.
   */
  private withAccountRecoveryMemberClient$<T>(
    operation: (client: AccountRecoveryMemberClient) => Promise<T>,
  ): Observable<T> {
    return this.accountService.activeAccount$.pipe(
      getUserId,
      take(1),
      switchMap((userId) => this.sdkService.userClient$(userId)),
      concatMap(async (sdk) => {
        using ref = sdk.take();
        return await operation(ref.value.account_recovery_member());
      }),
    );
  }

  /**
   * Runs an operation against the active user's crypto identity SDK client, holding the client only
   * for the duration of the operation. Keep this private.
   */
  private withCryptoIdentityClient$<T>(
    operation: (client: CryptoIdentityClient) => Promise<T>,
  ): Observable<T> {
    return this.accountService.activeAccount$.pipe(
      getUserId,
      take(1),
      switchMap((userId) => this.sdkService.userClient$(userId)),
      concatMap(async (sdk) => {
        using ref = sdk.take();
        return await operation(ref.value.crypto_identity());
      }),
    );
  }

  /** Handles the progress dialog while the action is executing */
  private trackProcessing<T>(length?: number): MonoTypeOperatorFunction<T> {
    return (source) =>
      defer(() => {
        this.startProcessing(length);
        return source;
      }).pipe(finalize(() => this.endProcessing()));
  }

  /** Marks every given member as failed with the message of a request that failed as a whole. */
  private failAll(ids: string[], error: unknown): BulkActionResult {
    const result = new BulkActionResult();
    result.failed = ids.map((id) => ({ id, error: this.sdkErrorMessage(error) }));
    return result;
  }

  /**
   * The SDK renders a rejected request as `error in response: status code <status>: <json body>`.
   * The server's own message inside that body is the one worth showing; anything else passes through.
   */
  private sdkErrorMessage(error: unknown): string {
    const message = this.errorMessage(error);
    const bodyStart = message.indexOf("{");
    if (bodyStart === -1) {
      return message;
    }

    try {
      const body: unknown = JSON.parse(message.slice(bodyStart, message.lastIndexOf("}") + 1));
      return new ErrorResponse(body, 0).getSingleMessage() || message;
    } catch {
      return message;
    }
  }

  /**
   * Turns a caught error into text that can be shown to the user. An `ErrorResponse` without a top-level
   * `Message` carries no `message`, and stringifying an object yields "[object Object]", so anything without
   * a usable message falls back to a generic one.
   */
  private errorMessage(error: unknown): string {
    if (error instanceof ErrorResponse) {
      return error.getSingleMessage() || this.i18nService.t("unexpectedError");
    }
    if (typeof error === "string" && error !== "") {
      return error;
    }
    const message = (error as { message?: unknown } | null)?.message;
    return typeof message === "string" && message !== ""
      ? message
      : this.i18nService.t("unexpectedError");
  }

  /**
   * Fetches the member's fingerprint from the SDK and has the admin verify it, unless they chose to
   * skip that. Returns `undefined` when the member has no public key, the admin cancels, or the
   * fetch fails.
   */
  async getFingerprintForConfirm(
    user: OrganizationUserView,
    organization: Organization,
  ): Promise<MemberFingerprint | undefined> {
    try {
      assertNonNullish(user, "Cannot confirm null user.");

      const fingerprints = await this.getMemberFingerprints(organization, [user.id]);
      const memberFingerprint = fingerprints.get(user.id);
      if (memberFingerprint == null) {
        return;
      }

      const fingerprint = memberFingerprint.fingerprint.fingerprintText;
      if (!(await this.approveFingerprint(user, fingerprint))) {
        return;
      }

      return memberFingerprint;
    } catch (e) {
      this.logService.error(`Handled exception: ${e}`);
    }
  }

  /**
   * Fetches the provider user's public key and has the admin verify its fingerprint, unless they
   * chose to skip that. The SDK holds no provider key, so providers keep this TS flow.
   *
   * @returns the public key, or `undefined` when cancelled or the fetch fails
   */
  async getPublicKeyForConfirm(user: ProviderUser): Promise<Uint8Array | undefined> {
    try {
      assertNonNullish(user, "Cannot confirm null user.");

      const publicKeyResponse = await this.apiService.getUserPublicKey(user.userId);
      const publicKey = Utils.fromB64ToArray(publicKeyResponse.publicKey);

      const fingerprint = await this.legacyCompatKeyService.getFingerprint(user.userId, publicKey);
      if (!(await this.approveFingerprint(user, fingerprint.join("-")))) {
        return;
      }

      return publicKey;
    } catch (e) {
      this.logService.error(`Handled exception: ${e}`);
    }
  }

  /** Shows the fingerprint for the admin to verify, unless they chose to skip that. */
  private async approveFingerprint(
    user: OrganizationUserView | ProviderUser,
    fingerprint: string,
  ): Promise<boolean> {
    const autoConfirmFingerPrint = await firstValueFrom(
      this.orgManagementPrefs.autoConfirmFingerPrints.state$,
    );
    if (autoConfirmFingerPrint) {
      return true;
    }

    this.logService.info(`User's fingerprint: ${fingerprint}`);
    const confirmed = UserConfirmComponent.open(this.dialogService, {
      data: { name: this.userNamePipe.transform(user), fingerprint },
    });
    return (await lastValueFrom(confirmed.closed)) === true;
  }
}

function toBulkResult(result: SdkOrganizationUserBulkResponse): OrganizationUserBulkResult {
  return { id: uuidAsString(result.id), error: result.error };
}

/** Splits per-member outcomes into the members that succeeded and the ones that reported an error. */
function partitionResults(results: OrganizationUserBulkResult[]): BulkActionResult {
  const partitioned = new BulkActionResult();
  for (const result of results) {
    if (result.error) {
      partitioned.failed.push({ id: result.id, error: result.error });
    } else {
      partitioned.successful.push(result);
    }
  }
  return partitioned;
}
