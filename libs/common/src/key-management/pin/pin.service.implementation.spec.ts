import { MockSdkService } from "../../platform/spec/mock-sdk.service";
import { UserId } from "../../types/guid";

import { PinService } from "./pin.service.implementation";

describe("PinService", () => {
  const userId = "00000000-0000-0000-0000-000000000000" as UserId;

  let sdkService: MockSdkService;
  let sut: PinService;

  beforeEach(() => {
    sdkService = new MockSdkService();
    sut = new PinService(sdkService);
  });

  /** The user's mocked `pin_settings()` client. */
  const pinSettings = () =>
    sdkService.simulate.userLogin(userId).user_crypto_management.mockDeep().pin_settings.mockDeep();

  describe("setPinLockType", () => {
    it("sets the current PIN again with the new lock type", async () => {
      const client = pinSettings();
      client.get_lock_type.mockResolvedValue("AfterFirstUnlock");
      client.get_pin.mockResolvedValue("1234");

      await sut.setPinLockType("BeforeFirstUnlock", userId);

      expect(client.set_pin).toHaveBeenCalledWith("1234", "BeforeFirstUnlock");
    });

    it("leaves the PIN alone when the lock type is unchanged", async () => {
      const client = pinSettings();
      client.get_lock_type.mockResolvedValue("AfterFirstUnlock");

      await sut.setPinLockType("AfterFirstUnlock", userId);

      expect(client.get_pin).not.toHaveBeenCalled();
      expect(client.set_pin).not.toHaveBeenCalled();
    });

    it("throws when no PIN is set", async () => {
      const client = pinSettings();
      client.get_lock_type.mockResolvedValue(undefined);
      client.get_pin.mockResolvedValue(undefined);

      await expect(sut.setPinLockType("BeforeFirstUnlock", userId)).rejects.toThrow(
        "No PIN is set",
      );
      expect(client.set_pin).not.toHaveBeenCalled();
    });
  });
});
