import { combineLatest, map, Observable, of, switchMap } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { CollectionService } from "@bitwarden/admin-console/common";

import { OrganizationService } from "../../admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "../../auth/abstractions/account.service";
import { getOptionalUserId, getUserId } from "../../auth/services/account.service";
import { uuidAsString } from "../../platform/abstractions/sdk/sdk.service";
import { getByIds } from "../../platform/misc";
import { CipherId } from "../../types/guid";
import { RevealedCipherService } from "../abstractions/revealed-cipher.service";
import { CipherView } from "../models/view/cipher.view";
import { CipherLike } from "../types/cipher-like";
import { RestrictedCipherAction, RestrictedCipherPolicy } from "../utils/restricted-cipher-policy";

/**
 * Service for managing user cipher authorization.
 */
export abstract class CipherAuthorizationService {
  /**
   * Determines if the user can delete the specified cipher.
   *
   * @param {CipherLike} cipher - The cipher object to evaluate for deletion permissions.
   * @param {boolean} isAdminConsoleAction - Optional. A flag indicating if the action is being performed from the admin console.
   *
   * @returns {Observable<boolean>} - An observable that emits a boolean value indicating if the user can delete the cipher.
   */
  abstract canDeleteCipher$: (
    cipher: CipherLike,
    isAdminConsoleAction?: boolean,
  ) => Observable<boolean>;

  /**
   * Determines if the user can restore the specified cipher.
   *
   * @param {CipherLike} cipher - The cipher object to evaluate for restore permissions.
   * @param {boolean} isAdminConsoleAction - Optional. A flag indicating if the action is being performed from the admin console.
   *
   * @returns {Observable<boolean>} - An observable that emits a boolean value indicating if the user can restore the cipher.
   */
  abstract canRestoreCipher$: (
    cipher: CipherLike,
    isAdminConsoleAction?: boolean,
  ) => Observable<boolean>;

  /**
   * Determines if the user can clone the specified cipher.
   *
   * @param {CipherLike} cipher - The cipher object to evaluate for cloning permissions.
   * @param {boolean} isAdminConsoleAction - Optional. A flag indicating if the action is being performed from the admin console.
   *
   * @returns {Observable<boolean>} - An observable that emits a boolean value indicating if the user can clone the cipher.
   */
  abstract canCloneCipher$: (
    cipher: CipherLike,
    isAdminConsoleAction?: boolean,
  ) => Observable<boolean>;

  /**
   * Determines if the user can edit the specified cipher.
   *
   * @param {CipherLike} cipher - The cipher object to evaluate for edit permissions.
   * @param {boolean} isAdminConsoleAction - Optional. A flag indicating if the action is being performed from the admin console.
   *
   * @returns {Observable<boolean>} - An observable that emits a boolean value indicating if the user can edit the cipher.
   */
  abstract canEditCipher$: (
    cipher: CipherLike,
    isAdminConsoleAction?: boolean,
  ) => Observable<boolean>;
}

/**
 * {@link CipherAuthorizationService}
 */
export class DefaultCipherAuthorizationService implements CipherAuthorizationService {
  constructor(
    private collectionService: CollectionService,
    private organizationService: OrganizationService,
    private accountService: AccountService,
    private revealedCipherService: RevealedCipherService,
  ) {}

  /** The active user's live revealed view of `cipher`, if any. */
  private revealed$ = (cipher: CipherLike): Observable<CipherView | undefined> =>
    this.accountService.activeAccount$.pipe(
      getOptionalUserId,
      switchMap((userId) =>
        userId == null || cipher.id == null
          ? of(new Map<CipherId, CipherView>())
          : this.revealedCipherService.revealed$(userId),
      ),
      map((revealed) => revealed.get(cipher.id as CipherId)),
    );

  private organization$ = (cipher: CipherLike) =>
    this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => this.organizationService.organizations$(userId)),
      map((orgs) => orgs.find((org) => org.id === cipher.organizationId)),
    );

  /**
   *
   * {@link CipherAuthorizationService.canDeleteCipher$}
   */
  canDeleteCipher$(cipher: CipherLike, isAdminConsoleAction?: boolean): Observable<boolean> {
    return this.revealed$(cipher).pipe(
      switchMap((revealed) =>
        RestrictedCipherPolicy.allows(cipher, RestrictedCipherAction.Delete, revealed)
          ? this.deletePermitted$(cipher, isAdminConsoleAction)
          : of(false),
      ),
    );
  }

  private deletePermitted$(
    cipher: CipherLike,
    isAdminConsoleAction?: boolean,
  ): Observable<boolean> {
    return this.organization$(cipher).pipe(
      map((organization) => {
        // Admin Console rules only cover org ciphers; a personal cipher (e.g. a clone) has its own.
        if (isAdminConsoleAction && cipher.organizationId != null) {
          // If the user is an admin, they can delete an unassigned cipher
          if (!cipher.collectionIds || cipher.collectionIds.length === 0) {
            return organization?.canEditUnassignedCiphers === true;
          }

          if (organization?.canEditAllCiphers) {
            return true;
          }
        }

        return !!cipher.permissions?.delete;
      }),
    );
  }

  /**
   *
   * {@link CipherAuthorizationService.canRestoreCipher$}
   */
  canRestoreCipher$(cipher: CipherLike, isAdminConsoleAction?: boolean): Observable<boolean> {
    return this.revealed$(cipher).pipe(
      switchMap((revealed) =>
        RestrictedCipherPolicy.allows(cipher, RestrictedCipherAction.Restore, revealed)
          ? this.restorePermitted$(cipher, isAdminConsoleAction)
          : of(false),
      ),
    );
  }

  private restorePermitted$(
    cipher: CipherLike,
    isAdminConsoleAction?: boolean,
  ): Observable<boolean> {
    return this.organization$(cipher).pipe(
      map((organization) => {
        // Admin Console rules only cover org ciphers; a personal cipher (e.g. a clone) has its own.
        if (isAdminConsoleAction && cipher.organizationId != null) {
          // If the user is an admin, they can restore an unassigned cipher
          if (!cipher.collectionIds || cipher.collectionIds.length === 0) {
            return organization?.canEditUnassignedCiphers === true;
          }

          if (organization?.canEditAllCiphers) {
            return true;
          }
        }

        return !!cipher.permissions?.restore;
      }),
    );
  }

  /**
   *
   * {@link CipherAuthorizationService.canEditCipher$}
   */
  canEditCipher$(cipher: CipherLike, isAdminConsoleAction: boolean = false): Observable<boolean> {
    return this.revealed$(cipher).pipe(
      switchMap((revealed) =>
        RestrictedCipherPolicy.allows(cipher, RestrictedCipherAction.Edit, revealed)
          ? this.editPermitted$(cipher, isAdminConsoleAction)
          : of(false),
      ),
    );
  }

  private editPermitted$(cipher: CipherLike, isAdminConsoleAction?: boolean): Observable<boolean> {
    return this.organization$(cipher).pipe(
      map((organization) => {
        // Admin Console rules only cover org ciphers; a personal cipher (e.g. a clone) has its own.
        if (isAdminConsoleAction && cipher.organizationId != null) {
          // If the user is an admin, they can edit an unassigned cipher
          if (!cipher.collectionIds || cipher.collectionIds.length === 0) {
            return organization?.canEditUnassignedCiphers === true;
          }

          if (organization?.canEditAllCiphers) {
            return true;
          }
        }

        return !!cipher.edit;
      }),
    );
  }

  /**
   * {@link CipherAuthorizationService.canCloneCipher$}
   */
  canCloneCipher$(cipher: CipherLike, isAdminConsoleAction?: boolean): Observable<boolean> {
    return this.revealed$(cipher).pipe(
      switchMap((revealed) =>
        RestrictedCipherPolicy.allows(cipher, RestrictedCipherAction.Clone, revealed)
          ? this.clonePermitted$(cipher, isAdminConsoleAction)
          : of(false),
      ),
    );
  }

  private clonePermitted$(cipher: CipherLike, isAdminConsoleAction?: boolean): Observable<boolean> {
    if (cipher.organizationId == null) {
      return of(true);
    }

    return combineLatest([
      this.organization$(cipher),
      this.accountService.activeAccount$.pipe(getUserId),
    ]).pipe(
      switchMap(([organization, userId]) => {
        // Admins and custom users can always clone when in the Admin Console
        if (
          isAdminConsoleAction &&
          organization &&
          (organization.isAdmin || organization.permissions?.editAnyCollection)
        ) {
          return of(true);
        }

        return this.collectionService.decryptedCollections$(userId).pipe(
          getByIds(cipher.collectionIds.map(uuidAsString)),
          map((allCollections) => allCollections.some((collection) => collection.manage)),
        );
      }),
    );
  }
}
