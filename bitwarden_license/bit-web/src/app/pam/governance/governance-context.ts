import { Signal, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute } from "@angular/router";
import { switchMap } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { getById } from "@bitwarden/common/platform/misc/rxjs-operators";

import { type GovernanceLinks, governanceLinks } from "./governance-links";

export type GovernanceContext = {
  organizationId: string;
  links: Signal<GovernanceLinks | null>;
};

/**
 * The organization id from the nearest route that carries it. A child route does not inherit the
 * parameter from its parent itself.
 */
export function organizationIdOf(route: ActivatedRoute): string {
  for (const r of [...route.pathFromRoot].reverse()) {
    const id = r.snapshot?.paramMap.get("organizationId");
    if (id != null) {
      return id;
    }
  }
  return "";
}

export function injectGovernanceContext(): GovernanceContext {
  const organizationId = organizationIdOf(inject(ActivatedRoute));
  const organizationService = inject(OrganizationService);
  const accountService = inject(AccountService);

  const organization = toSignal(
    accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => organizationService.organizations$(userId)),
      getById(organizationId),
    ),
  );
  const links = computed(() => {
    const org = organization();
    return org == null ? null : governanceLinks(org);
  });
  return { organizationId, links };
}
