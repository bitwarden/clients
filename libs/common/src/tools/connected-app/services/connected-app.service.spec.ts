import { mock } from "jest-mock-extended";
import { of } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { SymmetricCryptoKey } from "@bitwarden/legacy-crypto";

import { I18nService } from "../../../platform/abstractions/i18n.service";
import { SdkService } from "../../../platform/abstractions/sdk/sdk.service";
import { UserId } from "../../../types/guid";
import { UserKey } from "../../../types/key";
import { ConnectedAppData } from "../models/data/connected-app.data";

import { ConnectedAppStateProvider } from "./connected-app-state.provider.abstraction";
import { ConnectedAppService } from "./connected-app.service";

describe("ConnectedAppService", () => {
  const userId = "user-1" as UserId;
  let sdkService: ReturnType<typeof mock<SdkService>>;
  let i18nService: ReturnType<typeof mock<I18nService>>;
  let stateProvider: ReturnType<typeof mock<ConnectedAppStateProvider>>;
  let sut: ConnectedAppService;

  // Fake SDK connected-apps crypto client. The real methods are synchronous and operate on the
  // user key loaded in the SDK key store; here we just stub their string-in/string-out behaviour.
  const connectedAppsClient = {
    seal_secret: jest.fn<string, [string]>(),
    unseal_secret: jest.fn<string, [string]>(),
    rewrap_secret: jest.fn<string, [string, Uint8Array]>(),
    [Symbol.dispose]: jest.fn(),
  };

  const userKey = new SymmetricCryptoKey(new Uint8Array(64)) as UserKey;
  const newUserKey = new SymmetricCryptoKey(new Uint8Array(64).fill(1)) as UserKey;

  function mockUnlockedSdk() {
    const pmClient = { connected_apps: jest.fn().mockReturnValue(connectedAppsClient) };
    const rc = { take: () => ({ value: pmClient, [Symbol.dispose]: jest.fn() }) };
    sdkService.userClient$.mockReturnValue(of(rc) as never);
  }

  function data(id: string): ConnectedAppData {
    const d = new ConnectedAppData();
    d.id = id;
    d.partnerClientId = "partner.acme";
    d.name = "Acme Bot";
    d.key = "sealed-blob";
    d.creationDate = "2024-01-01T00:00:00.000Z";
    d.revisionDate = "2024-01-01T00:00:00.000Z";
    d.revokedDate = null;
    return d;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    sdkService = mock<SdkService>();
    i18nService = mock<I18nService>();
    stateProvider = mock<ConnectedAppStateProvider>();
    stateProvider.encryptedState$ = of([userId, {}]);
    mockUnlockedSdk();

    sut = new ConnectedAppService(sdkService, i18nService, stateProvider);
  });

  describe("encrypt", () => {
    it("seals the plaintext PSK via the SDK", async () => {
      connectedAppsClient.seal_secret.mockReturnValue("sealed-psk");

      const connection = await sut.encrypt("partner.acme", "Acme Bot", "plaintext-psk", userId);

      expect(connectedAppsClient.seal_secret).toHaveBeenCalledWith("plaintext-psk");
      expect(connection.partnerClientId).toBe("partner.acme");
      expect(connection.name).toBe("Acme Bot");
      expect(connection.key).toBe("sealed-psk");
    });

    it("throws when the SDK is unavailable", async () => {
      sdkService.userClient$.mockReturnValue(of(null) as never);

      await expect(sut.encrypt("partner.acme", "Acme Bot", "psk", userId)).rejects.toThrow();
    });
  });

  describe("replace/upsert/delete", () => {
    it("replace writes the record to state", async () => {
      const record = { a: data("a") };

      await sut.replace(record, userId);

      expect(stateProvider.setEncryptedConnectedApps).toHaveBeenCalledWith(record, userId);
    });

    it("upsert merges into existing state", async () => {
      stateProvider.getEncryptedConnectedApps.mockResolvedValue([userId, { a: data("a") }]);

      await sut.upsert(data("b"));

      expect(stateProvider.setEncryptedConnectedApps).toHaveBeenCalledWith(
        expect.objectContaining({ a: expect.anything(), b: expect.anything() }),
        userId,
      );
    });

    it("delete removes the id from state", async () => {
      stateProvider.getEncryptedConnectedApps.mockResolvedValue([
        userId,
        { a: data("a"), b: data("b") },
      ]);

      await sut.delete("a");

      const [written] = stateProvider.setEncryptedConnectedApps.mock.calls[0];
      expect(written).not.toHaveProperty("a");
      expect(written).toHaveProperty("b");
    });
  });

  describe("getRotatedData", () => {
    it("re-wraps each connection's PSK under the new user key via the SDK", async () => {
      stateProvider.encryptedState$ = of([userId, { a: data("a") }]);
      sut = new ConnectedAppService(sdkService, i18nService, stateProvider);
      connectedAppsClient.rewrap_secret.mockReturnValue("rewrapped-blob");

      const rotated = await sut.getRotatedData(userKey, newUserKey, userId);

      expect(connectedAppsClient.rewrap_secret).toHaveBeenCalledWith(
        "sealed-blob",
        newUserKey.toEncoded(),
      );
      expect(rotated).toHaveLength(1);
      expect(rotated[0].id).toBe("a");
      expect(rotated[0].key).toBe("rewrapped-blob");
    });

    it("throws when the new user key is missing", async () => {
      await expect(
        sut.getRotatedData(userKey, null as unknown as UserKey, userId),
      ).rejects.toThrow();
    });
  });
});
