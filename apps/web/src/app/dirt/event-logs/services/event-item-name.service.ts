import { inject, Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";

import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { EventView } from "@bitwarden/common/dirt/event-logs";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";

/**
 * Resolves item names for event log exports. Only items that still exist and that the current
 * user can read in the Admin Console vault get a name; any other id is left out of the returned map.
 */
@Injectable({ providedIn: "root" })
export class EventItemNameService {
  private cipherService = inject(CipherService);
  private restrictedItemTypesService = inject(RestrictedItemTypesService);

  async getItemNames(
    organization: Organization | undefined,
    events: EventView[],
  ): Promise<Map<string, string>> {
    const cipherIds = new Set(events.map((e) => e.cipherId).filter((id) => id != null));
    // Provider users who are not members can't use the org cipher endpoints.
    if (
      organization == null ||
      cipherIds.size === 0 ||
      (!organization.isMember && organization.isProviderUser)
    ) {
      return new Map();
    }

    // Same reads and filtering as the Admin Console vault: reading all org items requires access
    // to all of them, and restricted item types stay hidden.
    const ciphers = organization.canEditAllCiphers
      ? await this.cipherService.getAllFromApiForOrganization(organization.id)
      : await this.cipherService.getManyFromApiForOrganization(organization.id);
    const restricted = await firstValueFrom(this.restrictedItemTypesService.restricted$);

    return new Map(
      ciphers
        .filter(
          (c) =>
            cipherIds.has(c.id) &&
            !this.restrictedItemTypesService.isCipherRestricted(c, restricted),
        )
        .map((c) => [c.id, c.name]),
    );
  }
}
