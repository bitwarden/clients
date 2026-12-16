import { mock } from "jest-mock-extended";

import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { CipherType } from "@bitwarden/common/vault/enums";
import { RestrictedCipherType } from "@bitwarden/common/vault/services/restricted-item-types.service";

import { restrictionsFor } from "./import-destination-helpers";

describe("restrictionsFor", () => {
  const acme = mock<Organization>({ id: "acme-id" as OrganizationId, name: "Acme" });
  const globex = mock<Organization>({ id: "globex-id" as OrganizationId, name: "Globex" });
  const initech = mock<Organization>({ id: "initech-id" as OrganizationId, name: "Initech" });

  it("lists each organization with the types its policy removes, in type order", () => {
    // Acme restricts identities and cards; Globex restricts only cards; Initech has no policy.
    const restricted: RestrictedCipherType[] = [
      { cipherType: CipherType.Identity, allowViewOrgIds: [globex.id, initech.id] },
      { cipherType: CipherType.Card, allowViewOrgIds: [initech.id] },
    ];

    expect(restrictionsFor([acme, globex, initech], restricted)).toEqual([
      { organizationName: "Acme", types: [CipherType.Card, CipherType.Identity] },
      { organizationName: "Globex", types: [CipherType.Card] },
    ]);
  });

  it("returns nothing when no organization restricts an item type", () => {
    expect(restrictionsFor([acme, globex], [])).toEqual([]);
  });
});
