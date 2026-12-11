import { ActivatedRoute } from "@angular/router";

import { safeProvider, SafeProvider } from "@bitwarden/angular/platform/utils/safe-provider";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { DialogService } from "@bitwarden/components";

import {
  DefaultImportDestinationService,
  ImportCollectionServiceAbstraction,
  ImportDestinationCollections,
  ImportDestinationServiceAbstraction,
  ImportStagingServiceAbstraction,
  OrganizationImportDestinationService,
  SyncedImportDestinationService,
} from "../services";

import { DialogImportOutcomePresenter } from "./import-confirmation/dialog-import-outcome-presenter";
import { ImportOutcomePresenter } from "./import-confirmation/import-outcome-presenter";
import { importOwnerFromParams } from "./import-owner";
import { ImportShellStagingService } from "./import-shell-staging.service";

/** Providers shared by the progress bar, credential parsing and location selection. Each app's
 *  import shell provides them so the state lives only as long as the shell: the hand-off between
 *  the screens holds decrypted vault data.
 *
 *  `collectionService` is passed in because the importer can't import admin-console.
 *
 *  Passing `organizationCollections` makes the location step depend on the route: with an
 *  `organizationId` it offers only that organization, from its admin collections; without one it is
 *  the personal location step. */
export const importShellProviders = (
  collectionService: abstract new (...args: any) => ImportDestinationCollections,
  options: {
    organizationCollections?: abstract new (...args: any) => ImportCollectionServiceAbstraction;
  } = {},
): SafeProvider[] => [
  options.organizationCollections == null
    ? safeProvider({
        provide: ImportDestinationServiceAbstraction,
        useFactory: (
          organizationService: OrganizationService,
          collections: ImportDestinationCollections,
          policyService: PolicyService,
          accountService: AccountService,
          restrictedItemTypesService: RestrictedItemTypesService,
          i18nService: I18nService,
          syncService: SyncService,
          logService: LogService,
        ): ImportDestinationServiceAbstraction =>
          new SyncedImportDestinationService(
            new DefaultImportDestinationService(
              organizationService,
              collections,
              policyService,
              accountService,
              restrictedItemTypesService,
              i18nService,
            ),
            syncService,
            logService,
          ),
        deps: [
          OrganizationService,
          collectionService,
          PolicyService,
          AccountService,
          RestrictedItemTypesService,
          I18nService,
          SyncService,
          LogService,
        ],
      })
    : safeProvider({
        provide: ImportDestinationServiceAbstraction,
        useFactory: (
          route: ActivatedRoute,
          organizationService: OrganizationService,
          collections: ImportDestinationCollections,
          policyService: PolicyService,
          accountService: AccountService,
          restrictedItemTypesService: RestrictedItemTypesService,
          i18nService: I18nService,
          organizationCollections: ImportCollectionServiceAbstraction,
          syncService: SyncService,
          logService: LogService,
        ): ImportDestinationServiceAbstraction => {
          const owner = importOwnerFromParams(route.snapshot.paramMap);
          const inner =
            owner.kind === "personal"
              ? new DefaultImportDestinationService(
                  organizationService,
                  collections,
                  policyService,
                  accountService,
                  restrictedItemTypesService,
                  i18nService,
                )
              : new OrganizationImportDestinationService(
                  owner.organizationId,
                  organizationService,
                  organizationCollections,
                  accountService,
                  restrictedItemTypesService,
                  i18nService,
                  policyService,
                  collections,
                );
          return new SyncedImportDestinationService(inner, syncService, logService);
        },
        deps: [
          ActivatedRoute,
          OrganizationService,
          collectionService,
          PolicyService,
          AccountService,
          RestrictedItemTypesService,
          I18nService,
          options.organizationCollections,
          SyncService,
          LogService,
        ],
      }),
  safeProvider({
    provide: ImportStagingServiceAbstraction,
    useClass: ImportShellStagingService,
    deps: [],
  }),
  // Shows the result in a dialog. The browser shell provides its own after these.
  safeProvider({
    provide: ImportOutcomePresenter,
    useClass: DialogImportOutcomePresenter,
    deps: [DialogService],
  }),
];
