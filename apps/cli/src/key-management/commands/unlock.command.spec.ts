import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogoutService } from "@bitwarden/common/auth/logout";
import { EncryptedMigrator } from "@bitwarden/common/key-management/encrypted-migrator/encrypted-migrator.abstraction";
import { KeyConnectorService } from "@bitwarden/common/key-management/key-connector/abstractions/key-connector.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { UserKey } from "@bitwarden/common/types/key";
import { BiometricsStatus } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { CsprngArray } from "@bitwarden/legacy-crypto";
import { ConsoleLogService } from "@bitwarden/logging";
import {
  PureCrypto,
  SymmetricKey,
  isCryptoError,
  isEncryptionSettingsError,
} from "@bitwarden/sdk-internal";
import { UnlockService } from "@bitwarden/unlock";
import { UserId } from "@bitwarden/user-core";

import { MessageResponse } from "../../models/response/message.response";
import { I18nService } from "../../platform/services/i18n.service";
import { CliUtils } from "../../utils";
import { CliBiometricsService } from "../cli-biometrics-service";
import { ConvertToKeyConnectorCommand } from "../convert-to-key-connector.command";

import { UnlockCommand } from "./unlock.command";

jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  isCryptoError: jest.fn().mockReturnValue(false),
  isEncryptionSettingsError: jest.fn().mockReturnValue(false),
}));

describe("UnlockCommand", () => {
  let command: UnlockCommand;

  const accountService = mock<AccountService>();
  const logService = mock<ConsoleLogService>();
  const keyConnectorService = mock<KeyConnectorService>();
  const environmentService = mock<EnvironmentService>();
  const organizationApiService = mock<OrganizationApiServiceAbstraction>();
  const logoutService = mock<LogoutService>();
  const i18nService = mock<I18nService>();
  const encryptedMigrator = mock<EncryptedMigrator>();
  const unlockService = mock<UnlockService>();
  const biometricsService = mock<CliBiometricsService>();

  const mockMasterPassword = "testExample";
  const activeAccount: Account = {
    id: "user-id" as UserId,
    ...mockAccountInfoWith({
      email: "user@example.com",
      name: "User",
    }),
  };
  const mockSessionKey = new Uint8Array(64) as CsprngArray;
  const b64sessionKey = Utils.fromBufferToB64(mockSessionKey);
  const expectedSuccessMessage = new MessageResponse(
    "Your vault is now unlocked!",
    "\n" +
      "To unlock your vault, set your session key to the `BW_SESSION` environment variable. ex:\n" +
      '$ export BW_SESSION="' +
      b64sessionKey +
      '"\n' +
      '> $env:BW_SESSION="' +
      b64sessionKey +
      '"\n\n' +
      "You can also pass the session key to any command with the `--session` option. ex:\n" +
      "$ bw list items --session " +
      b64sessionKey,
  );
  expectedSuccessMessage.raw = b64sessionKey;

  beforeEach(async () => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    delete process.env.BW_NOINTERACTION;
    delete process.env.BW_QUIET;
    delete process.env.BW_RESPONSE;

    i18nService.t.mockImplementation((key: string) => key);
    accountService.activeAccount$ = of(activeAccount);
    keyConnectorService.convertAccountRequired$ = of(false);

    Object.defineProperty(SdkLoadService, "Ready", {
      value: Promise.resolve(),
      writable: true,
      configurable: true,
    });
    jest
      .spyOn(PureCrypto, "make_aes256_cbc_hmac_key")
      .mockReturnValue(b64sessionKey as SymmetricKey);

    command = new UnlockCommand(
      accountService,
      logService,
      keyConnectorService,
      environmentService,
      organizationApiService,
      logoutService,
      i18nService,
      encryptedMigrator,
      unlockService,
      biometricsService,
    );
  });

  describe("run", () => {
    test.each([null as unknown as Account, undefined as unknown as Account])(
      "returns error response when the active account is %s",
      async (account) => {
        accountService.activeAccount$ = of(account);

        const response = await command.run(mockMasterPassword, {});

        expect(response).not.toBeNull();
        expect(response.success).toEqual(false);
        expect(response.message).toEqual("No active account found");
        expect(unlockService.unlockWithMasterPassword).not.toHaveBeenCalled();
      },
    );

    test.each([null as unknown as string, undefined as unknown as string, ""])(
      "returns error response when the provided password is %s",
      async (mockMasterPassword) => {
        process.env.BW_NOINTERACTION = "true";

        const response = await command.run(mockMasterPassword, {});

        expect(response).not.toBeNull();
        expect(response.success).toEqual(false);
        expect(response.message).toEqual(
          "Master password is required. Try again in interactive mode or provide a password file or environment variable.",
        );
        expect(unlockService.unlockWithMasterPassword).not.toHaveBeenCalled();
      },
    );

    it("calls unlockService successfully", async () => {
      unlockService.unlockWithMasterPassword.mockResolvedValue(undefined);

      const response = await command.run(mockMasterPassword, {});

      expect(response).not.toBeNull();
      expect(response.success).toEqual(true);
      expect(response.data).toEqual(expectedSuccessMessage);
      expect(unlockService.unlockWithMasterPassword).toHaveBeenCalledWith(
        activeAccount.id,
        mockMasterPassword,
      );
      expect(biometricsService.getBiometricsStatusForUser).not.toHaveBeenCalled();
    });

    it("unlocks with a desktop biometric user key when no password was provided", async () => {
      process.env.BW_QUIET = "true";
      const userKey = mock<UserKey>();
      biometricsService.getBiometricsStatusForUser.mockResolvedValue(BiometricsStatus.Available);
      biometricsService.unlockWithBiometricsForUser.mockResolvedValue(userKey);
      unlockService.unlockWithDecryptedUserKey.mockResolvedValue(undefined);

      const response = await command.run(null, {});

      expect(response.success).toEqual(true);
      expect(biometricsService.unlockWithBiometricsForUser).toHaveBeenCalledWith(activeAccount.id);
      expect(unlockService.unlockWithDecryptedUserKey).toHaveBeenCalledWith(
        activeAccount.id,
        userKey,
      );
      expect(unlockService.unlockWithMasterPassword).not.toHaveBeenCalled();
      expect(encryptedMigrator.runMigrations).not.toHaveBeenCalled();
    });

    it("falls back to the master password prompt when desktop biometrics is unavailable", async () => {
      biometricsService.getBiometricsStatusForUser.mockResolvedValue(
        BiometricsStatus.DesktopDisconnected,
      );
      jest.spyOn(CliUtils, "getPassword").mockResolvedValue(mockMasterPassword);
      unlockService.unlockWithMasterPassword.mockResolvedValue(undefined);

      const response = await command.run(null, {});

      expect(response.success).toEqual(true);
      expect(unlockService.unlockWithMasterPassword).toHaveBeenCalledWith(
        activeAccount.id,
        mockMasterPassword,
      );
      expect(biometricsService.unlockWithBiometricsForUser).not.toHaveBeenCalled();
    });

    it("falls back when desktop biometric unlock is cancelled", async () => {
      process.env.BW_QUIET = "true";
      biometricsService.getBiometricsStatusForUser.mockResolvedValue(BiometricsStatus.Available);
      biometricsService.unlockWithBiometricsForUser.mockResolvedValue(null);
      jest.spyOn(CliUtils, "getPassword").mockResolvedValue(mockMasterPassword);
      unlockService.unlockWithMasterPassword.mockResolvedValue(undefined);

      const response = await command.run(null, {});

      expect(response.success).toEqual(true);
      expect(unlockService.unlockWithMasterPassword).toHaveBeenCalledWith(
        activeAccount.id,
        mockMasterPassword,
      );
    });

    it("does not attempt biometrics in non-interactive mode", async () => {
      process.env.BW_NOINTERACTION = "true";

      const response = await command.run(null, {});

      expect(response.success).toEqual(false);
      expect(biometricsService.getBiometricsStatusForUser).not.toHaveBeenCalled();
    });

    it("returns account data copy and logs the detail at debug level when unlock data is missing", async () => {
      unlockService.unlockWithMasterPassword.mockRejectedValue(
        new Error("Master password unlock data is required is null or undefined."),
      );

      const response = await command.run(mockMasterPassword, {});

      expect(response).not.toBeNull();
      expect(response.success).toEqual(false);
      expect(response.message).toEqual("cliAccountDataIncomplete");
      expect(logService.debug).toHaveBeenCalledWith(
        expect.stringContaining("Master password unlock data is required is null or undefined."),
      );
      expect(unlockService.unlockWithMasterPassword).toHaveBeenCalledWith(
        activeAccount.id,
        mockMasterPassword,
      );
    });

    it.each([
      {
        description: "a CryptoError",
        arrange: () => jest.mocked(isCryptoError).mockReturnValueOnce(true),
        error: Object.assign(new Error("Cryptography error, Invalid key"), {
          variant: "InvalidKey",
        }),
      },
      {
        description: "an EncryptionSettingsError with a crypto cause",
        arrange: () => jest.mocked(isEncryptionSettingsError).mockReturnValueOnce(true),
        error: Object.assign(new Error("Cryptography error, Mac verification failed"), {
          variant: "Crypto",
        }),
      },
    ])("returns invalidMasterPassword for $description", async ({ arrange, error }) => {
      arrange();
      unlockService.unlockWithMasterPassword.mockRejectedValue(error);

      const response = await command.run(mockMasterPassword, {});

      expect(response.success).toEqual(false);
      expect(response.message).toEqual("invalidMasterPassword");
    });

    describe("calls convertToKeyConnectorCommand if required", () => {
      let convertToKeyConnectorSpy: jest.SpyInstance;
      beforeEach(() => {
        keyConnectorService.convertAccountRequired$ = of(true);
        unlockService.unlockWithMasterPassword.mockResolvedValue(undefined);
      });

      it("returns error on failure", async () => {
        // Mock the ConvertToKeyConnectorCommand
        const mockRun = jest.fn().mockResolvedValue({ success: false, message: "convert failed" });
        convertToKeyConnectorSpy = jest
          .spyOn(ConvertToKeyConnectorCommand.prototype, "run")
          .mockImplementation(mockRun);

        const response = await command.run(mockMasterPassword, {});

        expect(response).not.toBeNull();
        expect(response.success).toEqual(false);
        expect(response.message).toEqual("convert failed");
        expect(convertToKeyConnectorSpy).toHaveBeenCalled();

        expect(unlockService.unlockWithMasterPassword).toHaveBeenCalledWith(
          activeAccount.id,
          mockMasterPassword,
        );
      });

      it("returns success on successful conversion", async () => {
        // Mock the ConvertToKeyConnectorCommand
        const mockRun = jest.fn().mockResolvedValue({ success: true });
        const convertToKeyConnectorSpy = jest
          .spyOn(ConvertToKeyConnectorCommand.prototype, "run")
          .mockImplementation(mockRun);

        const response = await command.run(mockMasterPassword, {});

        expect(response).not.toBeNull();
        expect(response.success).toEqual(true);
        expect(response.data).toEqual(expectedSuccessMessage);
        expect(convertToKeyConnectorSpy).toHaveBeenCalled();

        expect(unlockService.unlockWithMasterPassword).toHaveBeenCalledWith(
          activeAccount.id,
          mockMasterPassword,
        );
      });
    });
  });
});
