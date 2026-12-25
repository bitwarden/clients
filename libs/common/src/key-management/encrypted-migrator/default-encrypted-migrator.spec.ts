import { mock } from "jest-mock-extended";

// eslint-disable-next-line no-restricted-imports
import {
  BiometricStateService,
  BiometricsService,
  KdfConfigService,
  KeyService,
} from "@bitwarden/key-management";
import { LogService, Measurement } from "@bitwarden/logging";
import { UserKeyRotationServiceAbstraction } from "@bitwarden/user-crypto-management";

import { ClientType } from "../../enums";
import { ConfigService } from "../../platform/abstractions/config/config.service";
import { I18nService } from "../../platform/abstractions/i18n.service";
import { PlatformUtilsService } from "../../platform/abstractions/platform-utils.service";
import { SdkService } from "../../platform/abstractions/sdk/sdk.service";
import { StateProvider } from "../../platform/state";
import { SyncService } from "../../platform/sync";
import { UserId } from "../../types/guid";
import { CipherService } from "../../vault/abstractions/cipher.service";
import { InternalMasterPasswordServiceAbstraction } from "../master-password/abstractions/master-password.service.abstraction";

import { DefaultEncryptedMigrator } from "./default-encrypted-migrator";
import { BiometricPersistentMigration } from "./migrations/biometric-persistent-encryption-migration";
import { EncryptedMigration } from "./migrations/encrypted-migration";
import { MinimumKdfMigration } from "./migrations/minimum-kdf-migration";
import { OrganizationKeyIdBackfillMigration } from "./migrations/organization-key-id-backfill-migration";
import { UserKeyIdBackfillMigration } from "./migrations/user-key-id-backfill-migration";
import { V2KeyRotationMigration } from "./migrations/v2-key-rotation-migration";

jest.mock("./migrations/minimum-kdf-migration");
jest.mock("./migrations/biometric-persistent-encryption-migration");
jest.mock("./migrations/v2-key-rotation-migration");
jest.mock("./migrations/user-key-id-backfill-migration");
jest.mock("./migrations/organization-key-id-backfill-migration");

describe("EncryptedMigrator", () => {
  const mockKdfConfigService = mock<KdfConfigService>();
  const mockStateProvider = mock<StateProvider>();
  const mockI18nService = mock<I18nService>();
  const mockLogService = mock<LogService>({ startMeasurement: () => mock<Measurement>() });
  const configService = mock<ConfigService>();
  const masterPasswordService = mock<InternalMasterPasswordServiceAbstraction>();
  const syncService = mock<SyncService>();
  const mockKeyService = mock<KeyService>();
  const mockBiometricsService = mock<BiometricsService>();
  const mockBiometricStateService = mock<BiometricStateService>();
  const mockPlatformUtilsService = mock<PlatformUtilsService>();
  const mockUserKeyRotationService = mock<UserKeyRotationServiceAbstraction>();
  const mockCipherService = mock<CipherService>();

  let sut: DefaultEncryptedMigrator;
  const mockMigration = mock<MinimumKdfMigration>();
  const mockBiometricMigration = mock<BiometricPersistentMigration>();
  const mockV2KeyRotationMigration = mock<V2KeyRotationMigration>();
  const mockUserKeyIdBackfillMigration = mock<UserKeyIdBackfillMigration>();
  const mockOrganizationKeyIdBackfillMigration = mock<OrganizationKeyIdBackfillMigration>();
  const mockSdkService = mock<SdkService>();

  const mockUserId = "00000000-0000-0000-0000-000000000000" as UserId;
  const mockMasterPassword = "masterPassword123";

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock the MinimumKdfMigration constructor to return our mock
    (MinimumKdfMigration as jest.MockedClass<typeof MinimumKdfMigration>).mockImplementation(
      () => mockMigration,
    );
    (
      BiometricPersistentMigration as jest.MockedClass<typeof BiometricPersistentMigration>
    ).mockImplementation(() => mockBiometricMigration);
    (V2KeyRotationMigration as jest.MockedClass<typeof V2KeyRotationMigration>).mockImplementation(
      () => mockV2KeyRotationMigration,
    );
    (
      UserKeyIdBackfillMigration as jest.MockedClass<typeof UserKeyIdBackfillMigration>
    ).mockImplementation(() => mockUserKeyIdBackfillMigration);
    (
      OrganizationKeyIdBackfillMigration as jest.MockedClass<
        typeof OrganizationKeyIdBackfillMigration
      >
    ).mockImplementation(() => mockOrganizationKeyIdBackfillMigration);

    // Default biometric migration to no-op so it doesn't interfere with KDF migration tests
    mockBiometricMigration.needsMigration.mockResolvedValue("noMigrationNeeded");
    // Default v2 key rotation migration to no-op so it doesn't interfere with other tests
    mockV2KeyRotationMigration.needsMigration.mockResolvedValue("noMigrationNeeded");
    // Default user key id backfill to no-op so it doesn't interfere with other tests
    mockUserKeyIdBackfillMigration.needsMigration.mockResolvedValue("noMigrationNeeded");
    // Default organization key id backfill to no-op so it doesn't interfere with other tests
    mockOrganizationKeyIdBackfillMigration.needsMigration.mockResolvedValue("noMigrationNeeded");

    // Biometric migration is only registered on desktop
    mockPlatformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

    sut = new DefaultEncryptedMigrator(
      mockKdfConfigService,
      mockLogService,
      configService,
      masterPasswordService,
      syncService,
      mockKeyService,
      mockBiometricsService,
      mockBiometricStateService,
      mockPlatformUtilsService,
      mockUserKeyRotationService,
      mockCipherService,
      mockSdkService,
      mockStateProvider,
      mockI18nService,
    );
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  describe("runMigrations", () => {
    it("should throw error when userId is null", async () => {
      await expect(sut.runMigrations(null as any, null)).rejects.toThrow("userId");
    });

    it("should throw error when userId is undefined", async () => {
      await expect(sut.runMigrations(undefined as any, null)).rejects.toThrow("userId");
    });

    it("should not run migration when needsMigration returns 'noMigrationNeeded'", async () => {
      mockMigration.needsMigration.mockResolvedValue("noMigrationNeeded");

      await sut.runMigrations(mockUserId, null);

      expect(mockMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
      expect(mockMigration.runMigrations).not.toHaveBeenCalled();
    });

    it("should run migration when needsMigration returns 'needsMigration'", async () => {
      mockMigration.needsMigration.mockResolvedValue("needsMigration");

      await sut.runMigrations(mockUserId, mockMasterPassword);

      expect(mockMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
      expect(mockMigration.runMigrations).toHaveBeenCalledWith(mockUserId, mockMasterPassword);
    });

    it("should not run migrations concurrently when a skipped run finishes first", async () => {
      let finishFirstRun: () => void = () => {};
      mockMigration.needsMigration.mockResolvedValue("needsMigration");
      mockMigration.runMigrations.mockReturnValueOnce(
        new Promise<void>((resolve) => (finishFirstRun = resolve)),
      );

      const firstRun = sut.runMigrations(mockUserId, mockMasterPassword);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mockMigration.runMigrations).toHaveBeenCalledTimes(1);

      await sut.runMigrations(mockUserId, mockMasterPassword);
      await sut.runMigrations(mockUserId, mockMasterPassword);

      expect(mockMigration.runMigrations).toHaveBeenCalledTimes(1);
      expect(sut.isRunningMigrations()).toBe(true);

      finishFirstRun();
      await firstRun;
      expect(sut.isRunningMigrations()).toBe(false);
    });

    it("should run migration when needsMigration returns 'needsMigrationWithMasterPassword'", async () => {
      mockMigration.needsMigration.mockResolvedValue("needsMigrationWithMasterPassword");

      await sut.runMigrations(mockUserId, mockMasterPassword);

      expect(mockMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
      expect(mockMigration.runMigrations).toHaveBeenCalledWith(mockUserId, mockMasterPassword);
    });

    it("should throw error when migration needs master password but null is provided", async () => {
      mockMigration.needsMigration.mockResolvedValue("needsMigrationWithMasterPassword");

      await sut.runMigrations(mockUserId, null);
      expect(mockMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
      expect(mockMigration.runMigrations).not.toHaveBeenCalled();
    });

    it("should not run migrations when the only requirement is 'needsDataRecovery'", async () => {
      mockV2KeyRotationMigration.needsMigration.mockResolvedValue("needsDataRecovery");

      await sut.runMigrations(mockUserId, mockMasterPassword);

      expect(mockV2KeyRotationMigration.runMigrations).not.toHaveBeenCalled();
      expect(mockMigration.runMigrations).not.toHaveBeenCalled();
      expect(syncService.fullSync).not.toHaveBeenCalled();
    });

    it("should run the KDF migration but skip the v2 migration when it needs data recovery", async () => {
      mockMigration.needsMigration.mockResolvedValue("needsMigration");
      mockV2KeyRotationMigration.needsMigration.mockResolvedValue("needsDataRecovery");

      await sut.runMigrations(mockUserId, null);

      expect(mockMigration.runMigrations).toHaveBeenCalledWith(mockUserId, null);
      expect(mockV2KeyRotationMigration.runMigrations).not.toHaveBeenCalled();
    });

    it("should run multiple migrations", async () => {
      const mockSecondMigration = mock<EncryptedMigration>();
      mockSecondMigration.needsMigration.mockResolvedValue("needsMigration");

      (sut as any).migrations.push({
        name: "Test Second Migration",
        migration: mockSecondMigration,
      });

      mockMigration.needsMigration.mockResolvedValue("needsMigration");

      await sut.runMigrations(mockUserId, mockMasterPassword);

      expect(mockMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
      expect(mockSecondMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
      expect(mockMigration.runMigrations).toHaveBeenCalledWith(mockUserId, mockMasterPassword);
      expect(mockSecondMigration.runMigrations).toHaveBeenCalledWith(
        mockUserId,
        mockMasterPassword,
      );
    });

    it("should run the migrations in the expected order", async () => {
      const order: string[] = [];
      mockUserKeyIdBackfillMigration.needsMigration.mockResolvedValue("needsMigration");
      mockUserKeyIdBackfillMigration.runMigrations.mockImplementation(async () => {
        order.push("backfill");
      });
      mockMigration.needsMigration.mockResolvedValue("needsMigration");
      mockMigration.runMigrations.mockImplementation(async () => {
        order.push("kdf");
      });
      mockV2KeyRotationMigration.needsMigration.mockResolvedValue("needsMigration");
      mockV2KeyRotationMigration.runMigrations.mockImplementation(async () => {
        order.push("v2Rotation");
      });
      mockOrganizationKeyIdBackfillMigration.needsMigration.mockResolvedValue("needsMigration");
      mockOrganizationKeyIdBackfillMigration.runMigrations.mockImplementation(async () => {
        order.push("organizationBackfill");
      });

      await sut.runMigrations(mockUserId, mockMasterPassword);

      expect(order[0]).toBe("backfill");
      expect(order).toEqual(["backfill", "kdf", "v2Rotation", "organizationBackfill"]);
    });
  });

  describe("needsMigrations", () => {
    it("should return 'noMigrationNeeded' when no migrations are needed", async () => {
      mockMigration.needsMigration.mockResolvedValue("noMigrationNeeded");

      const result = await sut.needsMigrations(mockUserId);

      expect(result).toBe("noMigrationNeeded");
      expect(mockMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
    });

    it("should return 'needsMigration' when at least one migration needs to run", async () => {
      mockMigration.needsMigration.mockResolvedValue("needsMigration");

      const result = await sut.needsMigrations(mockUserId);

      expect(result).toBe("needsMigration");
      expect(mockMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
    });

    it("should return 'needsMigrationWithMasterPassword' when at least one migration needs master password", async () => {
      mockMigration.needsMigration.mockResolvedValue("needsMigrationWithMasterPassword");

      const result = await sut.needsMigrations(mockUserId);

      expect(result).toBe("needsMigrationWithMasterPassword");
      expect(mockMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
    });

    it("should prioritize 'needsMigrationWithMasterPassword' over 'needsMigration'", async () => {
      const mockSecondMigration = mock<EncryptedMigration>();
      mockSecondMigration.needsMigration.mockResolvedValue("needsMigration");

      (sut as any).migrations.push({
        name: "Test Second Migration",
        migration: mockSecondMigration,
      });

      mockMigration.needsMigration.mockResolvedValue("needsMigrationWithMasterPassword");

      const result = await sut.needsMigrations(mockUserId);

      expect(result).toBe("needsMigrationWithMasterPassword");
      expect(mockMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
      expect(mockSecondMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
    });

    it("should return 'needsMigration' when some migrations need running but none need master password", async () => {
      const mockSecondMigration = mock<EncryptedMigration>();
      mockSecondMigration.needsMigration.mockResolvedValue("noMigrationNeeded");

      (sut as any).migrations.push({
        name: "Test Second Migration",
        migration: mockSecondMigration,
      });

      mockMigration.needsMigration.mockResolvedValue("needsMigration");

      const result = await sut.needsMigrations(mockUserId);

      expect(result).toBe("needsMigration");
      expect(mockMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
      expect(mockSecondMigration.needsMigration).toHaveBeenCalledWith(mockUserId);
    });

    it.each([
      ["noMigrationNeeded", "needsDataRecovery", "needsDataRecovery"],
      ["needsDataRecovery", "needsDataRecovery", "needsDataRecovery"],
      ["needsMigration", "needsDataRecovery", "needsMigration"],
      ["needsMigrationWithMasterPassword", "needsDataRecovery", "needsMigrationWithMasterPassword"],
      ["needsMigrationWithMasterPassword", "needsMigration", "needsMigrationWithMasterPassword"],
      ["needsMigration", "noMigrationNeeded", "needsMigration"],
      ["noMigrationNeeded", "noMigrationNeeded", "noMigrationNeeded"],
    ] as const)(
      "should return '%s' + '%s' as '%s'",
      async (kdfRequirement, v2Requirement, expected) => {
        mockMigration.needsMigration.mockResolvedValue(kdfRequirement);
        mockV2KeyRotationMigration.needsMigration.mockResolvedValue(v2Requirement);

        const result = await sut.needsMigrations(mockUserId);

        expect(result).toBe(expected);
      },
    );

    it("should throw error when userId is null", async () => {
      await expect(sut.needsMigrations(null as any)).rejects.toThrow("userId");
    });

    it("should throw error when userId is undefined", async () => {
      await expect(sut.needsMigrations(undefined as any)).rejects.toThrow("userId");
    });
  });
});
