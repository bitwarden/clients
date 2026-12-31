import { firstValueFrom } from "rxjs";

import { V2UpgradeToken } from "@bitwarden/sdk-internal";

import { FakeAccountService, FakeStateProvider, mockAccountServiceWith } from "../../../../spec";
import { UserId } from "../../../types/guid";
import { V2_UPGRADE_TOKEN } from "../../state-definitions";

import { DefaultV2UpgradeTokenStateService } from "./default-v2-upgrade-token-state.service";

describe("DefaultV2UpgradeTokenStateService", () => {
  let sut: DefaultV2UpgradeTokenStateService;
  let accountService: FakeAccountService;
  let stateProvider: FakeStateProvider;

  const userId = "00000000-0000-0000-0000-000000000000" as UserId;
  const token = {
    wrapped_user_key_1: "wrapped-1",
    wrapped_user_key_2: "wrapped-2",
  } as unknown as V2UpgradeToken;

  beforeEach(() => {
    accountService = mockAccountServiceWith(userId);
    stateProvider = new FakeStateProvider(accountService);
    sut = new DefaultV2UpgradeTokenStateService(stateProvider);
  });

  describe("v2UpgradeToken$", () => {
    it("emits null when no token is stored", async () => {
      const result = await firstValueFrom(sut.v2UpgradeToken$(userId));
      expect(result).toBeNull();
    });

    it("emits the stored token", async () => {
      stateProvider.singleUser.getFake(userId, V2_UPGRADE_TOKEN).nextState(token);

      const result = await firstValueFrom(sut.v2UpgradeToken$(userId));
      expect(result).toEqual(token);
    });

    it("throws when userId is null", () => {
      expect(() => sut.v2UpgradeToken$(null as unknown as UserId)).toThrow(
        "userId is null or undefined.",
      );
    });

    it("throws when userId is undefined", () => {
      expect(() => sut.v2UpgradeToken$(undefined as unknown as UserId)).toThrow(
        "userId is null or undefined.",
      );
    });
  });
});
