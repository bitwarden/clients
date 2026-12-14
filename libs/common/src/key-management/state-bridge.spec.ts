import { mock } from "jest-mock-extended";
import { firstValueFrom } from "rxjs";

import { mockAccountServiceWith } from "../../spec/fake-account-service";
import { FakeStateProvider } from "../../spec/fake-state-provider";
import { Utils } from "../platform/misc/utils";
import { UserId } from "../types/guid";

import { DeviceKeyStorage } from "./device-trust/device-key-storage";
import { JsWasmStateBridge } from "./state-bridge";
import { SHOULD_TRUST_DEVICE } from "./state-definitions";

describe("JsWasmStateBridge", () => {
  const userId = Utils.newGuid() as UserId;

  let stateProvider: FakeStateProvider;
  let bridge: JsWasmStateBridge;

  beforeEach(() => {
    stateProvider = new FakeStateProvider(mockAccountServiceWith(userId));
    bridge = new JsWasmStateBridge(stateProvider, userId, mock<DeviceKeyStorage>());
  });

  describe("trust device choice", () => {
    it.each([
      ["Trust", true],
      ["DontTrust", false],
    ] as const)("stores %s as %s", async (choice, stored) => {
      await bridge.set_trust_device_choice(choice);

      const value = await firstValueFrom(stateProvider.getUserState$(SHOULD_TRUST_DEVICE, userId));
      expect(value).toBe(stored);
    });

    it.each([
      [true, "Trust"],
      [false, "DontTrust"],
      [null, null],
    ] as const)("reads %s as %s", async (stored, choice) => {
      await stateProvider.setUserState(SHOULD_TRUST_DEVICE, stored, userId);

      expect(await bridge.get_trust_device_choice()).toBe(choice);
    });

    it("clears the choice", async () => {
      await stateProvider.setUserState(SHOULD_TRUST_DEVICE, true, userId);

      await bridge.clear_trust_device_choice();

      expect(await bridge.get_trust_device_choice()).toBeNull();
    });
  });
});
