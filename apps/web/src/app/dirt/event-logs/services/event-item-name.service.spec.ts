import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { EventView } from "@bitwarden/common/dirt/event-logs";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";

import { EventItemNameService } from "./event-item-name.service";

describe("EventItemNameService", () => {
  let service: EventItemNameService;
  let cipherService: ReturnType<typeof mock<CipherService>>;
  let restrictedItemTypesService: ReturnType<typeof mock<RestrictedItemTypesService>>;

  const cipher = (id: string, name: string) => ({ id, name }) as CipherView;
  const event = (cipherId: string | null) => ({ cipherId }) as EventView;
  const ciphers = [cipher("cipher-1", "Shared AWS root"), cipher("cipher-2", "Office Wi-Fi")];

  beforeEach(() => {
    cipherService = mock<CipherService>();
    cipherService.getAllFromApiForOrganization.mockResolvedValue(ciphers);
    cipherService.getManyFromApiForOrganization.mockResolvedValue(ciphers);
    restrictedItemTypesService = mock<RestrictedItemTypesService>();
    (restrictedItemTypesService as { restricted$: unknown }).restricted$ = of([]);
    restrictedItemTypesService.isCipherRestricted.mockReturnValue(false);

    TestBed.configureTestingModule({
      providers: [
        { provide: CipherService, useValue: cipherService },
        { provide: RestrictedItemTypesService, useValue: restrictedItemTypesService },
      ],
    });
    service = TestBed.inject(EventItemNameService);
  });

  it("reads all org items when the user can edit all items", async () => {
    const organization = { id: "org-1", canEditAllCiphers: true } as Organization;

    const names = await service.getItemNames(organization, [event("cipher-1")]);

    expect(cipherService.getAllFromApiForOrganization).toHaveBeenCalledWith("org-1");
    expect(cipherService.getManyFromApiForOrganization).not.toHaveBeenCalled();
    expect(names).toEqual(new Map([["cipher-1", "Shared AWS root"]]));
  });

  it("reads only assigned items otherwise", async () => {
    const organization = { id: "org-1", canEditAllCiphers: false } as Organization;

    const names = await service.getItemNames(organization, [event("cipher-2")]);

    expect(cipherService.getManyFromApiForOrganization).toHaveBeenCalledWith("org-1");
    expect(cipherService.getAllFromApiForOrganization).not.toHaveBeenCalled();
    expect(names).toEqual(new Map([["cipher-2", "Office Wi-Fi"]]));
  });

  it("leaves out items that cannot be resolved", async () => {
    const organization = { id: "org-1", canEditAllCiphers: true } as Organization;

    const names = await service.getItemNames(organization, [event("deleted-cipher")]);

    expect(names.size).toBe(0);
  });

  it("leaves out restricted item types", async () => {
    const organization = { id: "org-1", canEditAllCiphers: true } as Organization;
    restrictedItemTypesService.isCipherRestricted.mockImplementation((c) => c === ciphers[0]);

    const names = await service.getItemNames(organization, [event("cipher-1"), event("cipher-2")]);

    expect(names).toEqual(new Map([["cipher-2", "Office Wi-Fi"]]));
  });

  it("does not load items for a provider user who is not a member", async () => {
    const organization = {
      id: "org-1",
      canEditAllCiphers: true,
      isMember: false,
      isProviderUser: true,
    } as Organization;

    const names = await service.getItemNames(organization, [event("cipher-1")]);

    expect(names.size).toBe(0);
    expect(cipherService.getAllFromApiForOrganization).not.toHaveBeenCalled();
  });

  it("does not load items when no event refers to one", async () => {
    const organization = { id: "org-1", canEditAllCiphers: true } as Organization;

    const names = await service.getItemNames(organization, [event(null)]);

    expect(names.size).toBe(0);
    expect(cipherService.getAllFromApiForOrganization).not.toHaveBeenCalled();
  });

  it("does not load items without an organization", async () => {
    const names = await service.getItemNames(undefined, [event("cipher-1")]);

    expect(names.size).toBe(0);
    expect(cipherService.getAllFromApiForOrganization).not.toHaveBeenCalled();
    expect(cipherService.getManyFromApiForOrganization).not.toHaveBeenCalled();
  });
});
