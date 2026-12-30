import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { DefaultActiveUserStateProvider, DefaultStateProvider } from "@bitwarden/state-internal";

import { FakeActiveUserAccessor, FakeStateProvider } from "../../../../spec/fake-state-provider";
import { Utils } from "../../../platform/misc/utils";
import { UserId } from "../../../types/guid";
import { RestrictedItemTypesService } from "../restricted-item-types.service";

import { VaultSettingsService } from "./vault-settings.service";

describe("VaultSettingsService", () => {
  let service: VaultSettingsService;
  let activeUser: FakeActiveUserAccessor;
  let restrictedItemTypesService: MockProxy<RestrictedItemTypesService>;

  const mockUserId = Utils.newGuid() as UserId;

  beforeEach(() => {
    activeUser = new FakeActiveUserAccessor(mockUserId);
    const fakeState = new FakeStateProvider(activeUser);
    const stateProvider = new DefaultStateProvider(
      new DefaultActiveUserStateProvider(activeUser, fakeState.singleUser),
      fakeState.singleUser,
      fakeState.global,
      fakeState.derived,
    );

    restrictedItemTypesService = mock<RestrictedItemTypesService>();
    (restrictedItemTypesService as any).restricted$ = of([]);

    service = new VaultSettingsService(stateProvider, restrictedItemTypesService);
  });

  it("defaults to fill and saves a separate click preference for each account", async () => {
    const viewOnClick = () => firstValueFrom(service.clickAutofillSuggestionsToView$);
    expect(await viewOnClick()).toBe(false);
    await service.setClickAutofillSuggestionsToView(true);
    expect(await viewOnClick()).toBe(true);

    activeUser.switch(Utils.newGuid() as UserId);
    expect(await viewOnClick()).toBe(false);
    activeUser.switch(mockUserId);
    expect(await viewOnClick()).toBe(true);
    await service.setClickAutofillSuggestionsToView(false);
    expect(await viewOnClick()).toBe(false);
  });

  describe("showAtRiskPasswordNotifications$", () => {
    it("defaults to true when no value is stored", async () => {
      const result = await firstValueFrom(service.showAtRiskPasswordNotifications$);
      expect(result).toBe(true);
    });

    it("emits false after setShowAtRiskPasswordNotifications(false)", async () => {
      await service.setShowAtRiskPasswordNotifications(false);
      const result = await firstValueFrom(service.showAtRiskPasswordNotifications$);
      expect(result).toBe(false);
    });

    it("emits true after setShowAtRiskPasswordNotifications(true)", async () => {
      await service.setShowAtRiskPasswordNotifications(false);
      await service.setShowAtRiskPasswordNotifications(true);
      const result = await firstValueFrom(service.showAtRiskPasswordNotifications$);
      expect(result).toBe(true);
    });
  });
});
