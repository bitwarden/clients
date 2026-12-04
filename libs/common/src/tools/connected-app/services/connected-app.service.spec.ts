import { mock } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { ConnectedAppType as SdkConnectedAppType } from "@bitwarden/sdk-internal";

import { I18nService } from "../../../platform/abstractions/i18n.service";
import { LogService } from "../../../platform/abstractions/log.service";
import { SdkService } from "../../../platform/abstractions/sdk/sdk.service";
import { UserId } from "../../../types/guid";
import { ConnectedAppType } from "../models/connected-app-type";
import { ConnectedAppData } from "../models/data/connected-app.data";

import { ConnectedAppStateProvider } from "./connected-app-state.provider.abstraction";
import { ConnectedAppService } from "./connected-app.service";

describe("ConnectedAppService", () => {
  const userId = "user-1" as UserId;
  let sdkService: ReturnType<typeof mock<SdkService>>;
  let i18nService: ReturnType<typeof mock<I18nService>>;
  let stateProvider: ReturnType<typeof mock<ConnectedAppStateProvider>>;
  let logService: ReturnType<typeof mock<LogService>>;
  let sut: ConnectedAppService;

  // Fake SDK connected-apps client. CRUD methods are async; the crypto helpers are synchronous.
  const connectedAppsClient = {
    create: jest.fn(),
    delete: jest.fn(),
    update_name: jest.fn(),
    update_data: jest.fn(),
    unseal_secret: jest.fn(),
    [Symbol.dispose]: jest.fn(),
  };

  function mockUnlockedSdk() {
    const pmClient = { connected_apps: jest.fn().mockReturnValue(connectedAppsClient) };
    const rc = { take: () => ({ value: pmClient, [Symbol.dispose]: jest.fn() }) };
    sdkService.userClient$.mockReturnValue(of(rc) as never);
  }

  function data(id: string): ConnectedAppData {
    const d = new ConnectedAppData();
    d.id = id;
    d.type = ConnectedAppType.AgentAccess;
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
    logService = mock<LogService>();
    stateProvider.encryptedState$ = of([userId, {}]);
    mockUnlockedSdk();

    sut = new ConnectedAppService(sdkService, i18nService, stateProvider, logService);
  });

  describe("create", () => {
    it("delegates to the SDK and returns the stored record plus the one-time PSK", async () => {
      connectedAppsClient.create.mockResolvedValue({
        connected_app: {
          id: "new-id",
          type: SdkConnectedAppType.AgentAccess,
          partnerClientId: "partner.acme",
          name: "Acme Bot",
          protectedData: "sealed-blob",
          creationDate: "2024-01-01T00:00:00.000Z",
          revisionDate: "2024-01-01T00:00:00.000Z",
          revokedDate: undefined,
        },
        psk: "plaintext-psk",
      });

      const result = await sut.create(
        ConnectedAppType.AgentAccess,
        "partner.acme",
        "Acme Bot",
        userId,
      );

      expect(connectedAppsClient.create).toHaveBeenCalledWith({
        type: SdkConnectedAppType.AgentAccess,
        partnerClientId: "partner.acme",
        name: "Acme Bot",
      });
      expect(result.connectedApp.id).toBe("new-id");
      expect(result.connectedApp.key).toBe("sealed-blob");
      expect(result.psk).toBe("plaintext-psk");
    });

    it("throws when the SDK is unavailable", async () => {
      sdkService.userClient$.mockReturnValue(of(null) as never);

      await expect(
        sut.create(ConnectedAppType.AgentAccess, "partner.acme", "Acme Bot", userId),
      ).rejects.toThrow();
    });
  });

  describe("revoke", () => {
    it("delegates deletion to the SDK", async () => {
      connectedAppsClient.delete.mockResolvedValue(undefined);

      await sut.revoke("some-id", userId);

      expect(connectedAppsClient.delete).toHaveBeenCalledWith("some-id");
    });
  });

  describe("updateData", () => {
    it("delegates the re-seal + store of a new data blob to the SDK", async () => {
      connectedAppsClient.update_data.mockResolvedValue(undefined);

      await sut.updateData("some-id", { transport: "new-transport-blob" }, userId);

      expect(connectedAppsClient.update_data).toHaveBeenCalledWith("some-id", {
        transport: "new-transport-blob",
      });
    });
  });

  describe("state mutations (sync)", () => {
    it("replace writes the record to state", async () => {
      const record = { a: data("a") };

      await sut.replace(record, userId);

      expect(stateProvider.setEncryptedConnectedApps).toHaveBeenCalledWith(record, userId);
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

  describe("connectedAppViews$", () => {
    it("skips a connection that fails to decrypt instead of hiding all of them", async () => {
      i18nService.collator = null;
      const a = data("a");
      a.key = "sealed-blob-a";
      const b = data("b");
      b.key = "sealed-blob-b";
      // "a" decrypts; "b" throws (e.g. a newer DataEnvelope format written by another device).
      connectedAppsClient.unseal_secret.mockImplementation((key: string) => {
        if (key === "sealed-blob-b") {
          throw new Error("Unsupported format version");
        }
        return { psk: "psk-plaintext" };
      });
      stateProvider.encryptedState$ = of([userId, { a, b }]);
      sut = new ConnectedAppService(sdkService, i18nService, stateProvider, logService);

      const views = await firstValueFrom(sut.connectedAppViews$);

      expect(views).toHaveLength(1);
      expect(views[0].id).toBe("a");
      expect(logService.error).toHaveBeenCalled();
    });
  });
});
