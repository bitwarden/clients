import { MockProxy, mock } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SshKeyApi } from "@bitwarden/common/vault/models/api/ssh-key.api";
import { SshKeyData } from "@bitwarden/common/vault/models/data/ssh-key.data";
import { DialogService, ToastService } from "@bitwarden/components";
import * as sdkInternal from "@bitwarden/sdk-internal";

import { DefaultSshImportPromptService } from "./default-ssh-import-prompt.service";

jest.mock("@bitwarden/sdk-internal");

const exampleSshKey = {
  privateKey: "private_key",
  publicKey: "public_key",
  fingerprint: "key_fingerprint",
} as sdkInternal.SshKeyView;

const exampleEcdsaKey = {
  privateKey: "ecdsa_private_key",
  publicKey: "ecdsa-sha2-nistp256 AAAA...",
  fingerprint: "ecdsa_fingerprint",
} as sdkInternal.SshKeyView;

const exampleEd25519Key = {
  privateKey: "ed25519_private_key",
  publicKey: "ssh-ed25519 AAAA...",
  fingerprint: "ed25519_fingerprint",
} as sdkInternal.SshKeyView;

const exampleEcdsaP384Key = {
  privateKey: "ecdsa_p384_private_key",
  publicKey: "ecdsa-sha2-nistp384 AAAA...",
  fingerprint: "ecdsa_p384_fingerprint",
} as sdkInternal.SshKeyView;

const exampleSshKeyData = new SshKeyData(
  new SshKeyApi({
    publicKey: exampleSshKey.publicKey,
    privateKey: exampleSshKey.privateKey,
    keyFingerprint: exampleSshKey.fingerprint,
  }),
);

describe("SshImportPromptService", () => {
  let sshImportPromptService: DefaultSshImportPromptService;

  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let i18nService: MockProxy<I18nService>;
  let logService: MockProxy<LogService>;

  beforeEach(() => {
    dialogService = mock<DialogService>();
    toastService = mock<ToastService>();
    platformUtilsService = mock<PlatformUtilsService>();
    i18nService = mock<I18nService>();
    logService = mock<LogService>();

    sshImportPromptService = new DefaultSshImportPromptService(
      dialogService,
      toastService,
      platformUtilsService,
      i18nService,
      logService,
    );
    jest.clearAllMocks();
  });

  describe("importSshKeyFromClipboard()", () => {
    it("imports unencrypted ssh key", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(exampleSshKey);
      platformUtilsService.readFromClipboard.mockResolvedValue("ssh_key");
      expect(await sshImportPromptService.importSshKeyFromClipboard()).toEqual(exampleSshKeyData);
    });

    it("requests password for encrypted ssh key", async () => {
      jest
        .spyOn(sdkInternal, "import_ssh_key")
        .mockImplementationOnce(() => {
          throw { variant: "PasswordRequired" };
        })
        .mockImplementationOnce(() => exampleSshKey);
      dialogService.open.mockReturnValue({ closed: new BehaviorSubject("password") } as any);
      platformUtilsService.readFromClipboard.mockResolvedValue("ssh_key");

      expect(await sshImportPromptService.importSshKeyFromClipboard()).toEqual(exampleSshKeyData);
      expect(dialogService.open).toHaveBeenCalled();
    });

    it("cancels when no password was provided", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementationOnce(() => {
        throw { variant: "PasswordRequired" };
      });
      dialogService.open.mockReturnValue({ closed: new BehaviorSubject("") } as any);
      platformUtilsService.readFromClipboard.mockResolvedValue("ssh_key");

      expect(await sshImportPromptService.importSshKeyFromClipboard()).toEqual(null);
      expect(dialogService.open).toHaveBeenCalled();
    });

    it("passes through error on no password", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementationOnce(() => {
        throw { variant: "UnsupportedKeyType" };
      });
      platformUtilsService.readFromClipboard.mockResolvedValue("ssh_key");

      expect(await sshImportPromptService.importSshKeyFromClipboard()).toEqual(null);
      expect(i18nService.t).toHaveBeenCalledWith("sshKeyTypeUnsupported");
    });

    it("passes through error with password", async () => {
      jest
        .spyOn(sdkInternal, "import_ssh_key")
        .mockClear()
        .mockImplementationOnce(() => {
          throw { variant: "PasswordRequired" };
        })
        .mockImplementationOnce(() => {
          throw { variant: "UnsupportedKeyType" };
        });
      platformUtilsService.readFromClipboard.mockResolvedValue("ssh_key");
      dialogService.open.mockReturnValue({ closed: new BehaviorSubject("password") } as any);

      expect(await sshImportPromptService.importSshKeyFromClipboard()).toEqual(null);
      expect(i18nService.t).toHaveBeenCalledWith("sshKeyTypeUnsupported");
    });

    it("imports ECDSA key", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(exampleEcdsaKey);
      platformUtilsService.readFromClipboard.mockResolvedValue("ecdsa_key");
      dialogService.openSimpleDialog.mockResolvedValue(true);

      expect(await sshImportPromptService.importSshKeyFromClipboard()).not.toBeNull();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success" }),
      );
    });

    it.each([
      ["Ed25519", exampleEd25519Key],
      ["ECDSA P-256", exampleEcdsaKey],
    ])("warns before importing an outdated %s key and aborts when declined", async (_, key) => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(key);
      platformUtilsService.readFromClipboard.mockResolvedValue("ssh_key");
      dialogService.openSimpleDialog.mockResolvedValue(false);

      expect(await sshImportPromptService.importSshKeyFromClipboard()).toBeNull();
      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "warning",
          content: { key: "sshKeyOutdatedTypeDesc" },
        }),
      );
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("imports an outdated key when the warning is confirmed", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(exampleEd25519Key);
      platformUtilsService.readFromClipboard.mockResolvedValue("ssh_key");
      dialogService.openSimpleDialog.mockResolvedValue(true);

      expect(await sshImportPromptService.importSshKeyFromClipboard()).not.toBeNull();
      expect(dialogService.openSimpleDialog).toHaveBeenCalled();
    });

    it.each([
      ["RSA", exampleSshKey],
      ["ECDSA P-384", exampleEcdsaP384Key],
    ])("does not warn before importing a %s key", async (_, key) => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(key);
      platformUtilsService.readFromClipboard.mockResolvedValue("ssh_key");

      expect(await sshImportPromptService.importSshKeyFromClipboard()).not.toBeNull();
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
    });
  });
});
