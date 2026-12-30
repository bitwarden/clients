import { computed, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { catchError, combineLatest, map, of, switchMap } from "rxjs";

import {
  filterOrganizationsByOwnershipPolicy,
  isConfirmedEnabledMemberOrg,
  OrganizationService,
} from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getOptionalUserId } from "@bitwarden/common/auth/services/account.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";

import { SettingsSection, settingsSection } from "../definitions/setting-definition";

import {
  APPEARANCE_SETTINGS,
  AppearanceSettingsSectionComponent,
} from "./appearance-settings-section.component";
import {
  DEFAULT_ITEM_OWNER_SETTINGS,
  DefaultItemOwnerSettingsSectionComponent,
} from "./default-item-owner-settings-section.component";
import { runInBackgroundDescriptionKey, showOpenAtLogin } from "./startup-settings";
import {
  STARTUP_SETTINGS,
  StartupSettingsSectionComponent,
} from "./startup-settings-section.component";
import {
  VAULT_DISPLAY_SETTINGS,
  VaultDisplaySettingsSectionComponent,
} from "./vault-display-settings-section.component";

export const GENERAL_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  settingsSection({
    id: "appearance",
    headingKey: "appearanceHeader",
    component: AppearanceSettingsSectionComponent,
    settings: APPEARANCE_SETTINGS,
  }),
  settingsSection({
    id: "vaultDisplay",
    headingKey: "vaultDisplayHeader",
    component: VaultDisplaySettingsSectionComponent,
    settings: VAULT_DISPLAY_SETTINGS,
  }),
  settingsSection({
    id: "newItemDefaults",
    headingKey: "newItemDefaultsHeader",
    component: DefaultItemOwnerSettingsSectionComponent,
    settings: DEFAULT_ITEM_OWNER_SETTINGS,
    setup: () => {
      // Optional so stories and unit tests that omit account/org services still mount cleanly.
      const accountService = inject(AccountService, { optional: true });
      const organizationService = inject(OrganizationService, { optional: true });
      const policyService = inject(PolicyService, { optional: true });
      const vaultSettingsService = inject(VaultSettingsService, { optional: true });

      const ownerState$ =
        accountService && organizationService
          ? accountService.activeAccount$.pipe(
              getOptionalUserId,
              switchMap((userId) => {
                if (!userId) {
                  return of({ hasOrganizations: false, hasSelectedOrg: false });
                }
                const orgs$ = organizationService
                  .organizations$(userId)
                  .pipe(map((orgs) => orgs.filter(isConfirmedEnabledMemberOrg)));
                const policies$ = policyService
                  ? policyService.policiesByType$(PolicyType.OrganizationDataOwnership, userId)
                  : of([]);
                const savedOrgId$ = vaultSettingsService
                  ? vaultSettingsService.defaultItemOrganizationId$
                  : of(null);

                return combineLatest([orgs$, policies$, savedOrgId$]).pipe(
                  map(([orgs, policies, savedOrgId]) => {
                    const selectableOrgs = filterOrganizationsByOwnershipPolicy(orgs, policies);
                    const selectedOrgId = resolveSelectedOrgId(
                      savedOrgId,
                      selectableOrgs,
                      policies.length === 0,
                    );

                    return {
                      hasOrganizations: orgs.length > 0,
                      hasSelectedOrg: selectedOrgId != null,
                    };
                  }),
                );
              }),
              catchError(() => of({ hasOrganizations: false, hasSelectedOrg: false })),
            )
          : of({ hasOrganizations: false, hasSelectedOrg: false });

      const ownerState = toSignal(ownerState$, {
        initialValue: { hasOrganizations: false, hasSelectedOrg: false },
      });

      return {
        defaultItemOwner: { visible: computed(() => ownerState().hasOrganizations) },
        defaultItemCollection: { visible: computed(() => ownerState().hasSelectedOrg) },
      };
    },
  }),
  settingsSection({
    id: "startup",
    headingKey: "startupHeader",
    component: StartupSettingsSectionComponent,
    settings: STARTUP_SETTINGS,
    setup: () => ({
      runInBackground: {
        descriptionKey: signal(
          runInBackgroundDescriptionKey(inject(PlatformUtilsService).getDevice()),
        ),
      },
      openAtLogin: { visible: signal(showOpenAtLogin()) },
    }),
  }),
];

function resolveSelectedOrgId(
  savedOrgId: OrganizationId | null,
  selectableOrgs: Organization[],
  allowPersonal: boolean,
): OrganizationId | null {
  if (savedOrgId != null && selectableOrgs.some((o) => o.id === savedOrgId)) {
    return savedOrgId;
  }
  if (!allowPersonal && selectableOrgs.length > 0) {
    return selectableOrgs[0].id;
  }
  return null;
}
