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
  OrganizationUserBulkPublicKeyResponse,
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
import { OrgKey } from "@bitwarden/common/types/key";
import { DialogService } from "@bitwarden/components";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, LegacyCompatKeyService } from "@bitwarden/legacy-crypto";
import {
  AccountRecoveryAction,
  AccountRecoveryEnrollmentVerification,
  AccountRecoveryMemberClient,
  OrganizationId as SdkOrganizationId,
  OrganizationUserBulkResponse as SdkOrganizationUserBulkResponse,
  OrganizationUserId,
  OrganizationUserStatusType,
  OrganizationUsersManagementClient,
  UnsignedSharedKeyNamespace,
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
  private keyService = inject(KeyService);
  private encryptService = inject(EncryptService);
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

  async confirmUser(
    user: OrganizationUserView,
    publicKey: Uint8Array,
    organization: Organization,
  ): Promise<MemberActionResult> {
    this.startProcessing();
    try {
      await firstValueFrom(
        this.organizationUserService.confirmUser(organization, user.id, publicKey),
      );
      return { success: true };
    } catch (error) {
      return { success: false, error: this.errorMessage(error) };
    } finally {
      this.endProcessing();
    }
  }

  /**
   * The fingerprint phrase of the organization's public key, for the member to verify before they
   * enroll in account recovery. The words are already joined with `-`.
   *
   * Errors are thrown rather than returned as a {@link MemberActionResult}: there is no phrase
   * to show the member if this fails, and enrollment must not continue without one.
   */
  async getAccountRecoveryFingerprint(organizationId: OrganizationId): Promise<string> {
    return await firstValueFrom(
      this.withAccountRecoveryMemberClient$((client) =>
        client.get_organization_public_key_fingerprint(asUuid<SdkOrganizationId>(organizationId)),
      ),
    );
  }

  /**
   * Fetches the members' public keys and works out each one's fingerprint phrase, for the admin to
   * verify before {@link bulkConfirm}. A member without a usable key (no row, a null key, or a key
   * the fingerprint can't be made from) is returned in `withoutKey` as "No public key available".
   * If the keys can't be fetched at all, every member is returned in `withoutKey` with the error.
   */
  getConfirmKeys(
    organization: Organization,
    members: OrganizationUserView[],
  ): Observable<ConfirmKeys> {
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
   * `fingerprintPhrase` is the phrase the member confirmed, from
   * {@link getAccountRecoveryFingerprint}. The SDK re-derives the phrase from the key it is about
   * to encapsulate to and refuses if they differ, so a key swapped between the two calls cannot be
   * enrolled against.
   */
  async enrollInAccountRecovery(
    organizationId: OrganizationId,
    verification: AccountRecoveryEnrollmentVerification,
    fingerprintPhrase: string,
  ): Promise<MemberActionResult> {
    try {
      await firstValueFrom(
        this.withAccountRecoveryMemberClient$((client) =>
          client.enroll_in_account_recovery(
            asUuid<SdkOrganizationId>(organizationId),
            verification,
            { manuallyTrustedFingerprint: { fingerprintPhrase } },
          ),
        ),
      );
      return { success: true };
    } catch (error) {
      return { success: false, error: this.sdkErrorMessage(error) };
    }
  }

  /**
   * Recovers a member's account as an organization admin: resets their master password, their
   * two-step login, or both, as described by `action`.
   *
   * The SDK decrypts the member's account recovery key with the organization's private key,
   * derives the new master password's authentication and unlock data from it, and posts the
   * request. This replaces `OrganizationUserResetPasswordService.recoverAccount`, which does the
   * same work in TypeScript.
   */
  async recoverAccount(
    organizationId: OrganizationId,
    organizationUserId: string,
    action: AccountRecoveryAction,
  ): Promise<MemberActionResult> {
    try {
      await firstValueFrom(
        this.withMembersManagementClient$((client) =>
          client.recover_account(
            asUuid<SdkOrganizationId>(organizationId),
            asUuid<OrganizationUserId>(organizationUserId),
            action,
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
   * Confirms the members in one request, wrapping the org key with the exact public key bytes each
   * member's fingerprint phrase was made from. The request also carries the encrypted default
   * collection name. If the org key can't be loaded or any wrap fails, nothing is sent and every
   * member fails.
   */
  bulkConfirm(organization: Organization, withKey: ConfirmKey[]): Observable<BulkActionResult> {
    if (withKey.length === 0) {
      return of(new BulkActionResult());
    }

    const ids = withKey.map((entry) => entry.id);
    return defer(() => this.wrapOrgKeyForEach(organization, withKey)).pipe(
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
    members: OrganizationUserView[],
  ): Promise<ConfirmKeys> {
    const activeUserId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    const response = await this.organizationUserApiService.postOrganizationUsersPublicKey(
      organization.id,
      members.map((member) => member.id),
      activeUserId,
    );
    const rows = new Map(response.data.map((row) => [row.id, row]));

    const confirmKeys = await Promise.all(
      members.map((member) => this.toConfirmKey(rows.get(member.id))),
    );

    const result: ConfirmKeys = { withKey: [], withoutKey: [] };
    members.forEach((member, i) => {
      const confirmKey = confirmKeys[i];
      if (confirmKey != null) {
        result.withKey.push(confirmKey);
      } else {
        result.withoutKey.push({
          id: member.id,
          error: this.i18nService.t("noPublicKeyAvailable"),
        });
      }
    });
    return result;
  }

  /** The member's key and fingerprint phrase, or `undefined` when there's no usable key. */
  private async toConfirmKey(
    row: OrganizationUserBulkPublicKeyResponse | undefined,
  ): Promise<ConfirmKey | undefined> {
    if (row?.key == null || row.key === "") {
      return undefined;
    }
    try {
      const publicKey = Utils.fromB64ToArray(row.key);
      const fingerprint = await this.legacyCompatKeyService.getFingerprint(row.userId, publicKey);
      if (fingerprint == null || fingerprint.length === 0) {
        return undefined;
      }
      return { id: row.id, userId: row.userId, publicKey, fingerprint: fingerprint.join("-") };
    } catch {
      return undefined;
    }
  }

  /** Wraps the org key for each member. Throws if the key is missing or any wrap fails. */
  private async wrapOrgKeyForEach(
    organization: Organization,
    withKey: ConfirmKey[],
  ): Promise<{ id: string; key: string }[]> {
    const orgKey = await firstValueFrom(
      this.accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) => this.keyService.orgKeys$(userId)),
        map((orgKeys): OrgKey | undefined => orgKeys?.[organization.id as OrganizationId]),
      ),
    );
    if (orgKey == null) {
      throw new Error("Organization key not found.");
    }

    return await Promise.all(
      withKey.map(async ({ id, publicKey }) => {
        const encryptedKey = await this.encryptService.encapsulateKeyUnsigned(
          orgKey,
          publicKey,
          UnsignedSharedKeyNamespace.OrganizationKey,
        );
        if (encryptedKey?.encryptedString == null) {
          throw new Error("Wrapped key is empty.");
        }
        return { id, key: encryptedKey.encryptedString };
      }),
    );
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
   * Shared dialog workflow that returns the public key when the user accepts the selected confirmation
   * action.
   *
   * @param user - The user to confirm (must implement ConfirmableUser interface)
   * @param userNamePipe - Pipe to transform user names for display
   * @param orgManagementPrefs - Service providing organization management preferences
   * @returns Promise containing the pulic key that resolves when the confirm action is accepted
   * or undefined when cancelled
   */
  async getPublicKeyForConfirm(
    user: OrganizationUserView | ProviderUser,
  ): Promise<Uint8Array | undefined> {
    try {
      assertNonNullish(user, "Cannot confirm null user.");

      const autoConfirmFingerPrint = await firstValueFrom(
        this.orgManagementPrefs.autoConfirmFingerPrints.state$,
      );

      const publicKeyResponse = await this.apiService.getUserPublicKey(user.userId);
      const publicKey = Utils.fromB64ToArray(publicKeyResponse.publicKey);

      if (autoConfirmFingerPrint == null || !autoConfirmFingerPrint) {
        const fingerprint = await this.legacyCompatKeyService.getFingerprint(
          user.userId,
          publicKey,
        );
        this.logService.info(`User's fingerprint: ${fingerprint.join("-")}`);

        const confirmed = UserConfirmComponent.open(this.dialogService, {
          data: {
            name: this.userNamePipe.transform(user),
            userId: user.userId,
            publicKey: publicKey,
          },
        });

        if (!(await lastValueFrom(confirmed.closed))) {
          return;
        }
      }

      return publicKey;
    } catch (e) {
      this.logService.error(`Handled exception: ${e}`);
    }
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
