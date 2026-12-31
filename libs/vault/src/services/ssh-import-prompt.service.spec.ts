import { MockProxy, mock } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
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

const examplePostQuantumKey = {
  privateKey: "mldsa_private_key",
  publicKey: "ssh-mldsa44-ed25519 AAAA...",
  fingerprint: "mldsa_fingerprint",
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
  let configService: MockProxy<ConfigService>;
  let logService: MockProxy<LogService>;

  beforeEach(() => {
    dialogService = mock<DialogService>();
    toastService = mock<ToastService>();
    platformUtilsService = mock<PlatformUtilsService>();
    i18nService = mock<I18nService>();
    configService = mock<ConfigService>();
    logService = mock<LogService>();

    configService.getFeatureFlag.mockResolvedValue(false);

    sshImportPromptService = new DefaultSshImportPromptService(
      dialogService,
      toastService,
      platformUtilsService,
      i18nService,
      configService,
      logService,
    );
    jest.clearAllMocks();
    i18nService.t.mockImplementation((key) => key);
  });

  describe("importSshKey()", () => {
    it("imports unencrypted ssh key", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(exampleSshKey);
      expect(await sshImportPromptService.importSshKey("ssh_key")).toEqual(exampleSshKeyData);
    });

    it("requests password for encrypted ssh key", async () => {
      jest
        .spyOn(sdkInternal, "import_ssh_key")
        .mockImplementationOnce(() => {
          throw { variant: "PasswordRequired" };
        })
        .mockImplementationOnce(() => exampleSshKey);
      dialogService.open.mockReturnValue({ closed: new BehaviorSubject("password") } as any);

      expect(await sshImportPromptService.importSshKey("ssh_key")).toEqual(exampleSshKeyData);
      expect(dialogService.open).toHaveBeenCalled();
    });

    it("cancels when no password was provided", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementationOnce(() => {
        throw { variant: "PasswordRequired" };
      });
      dialogService.open.mockReturnValue({ closed: new BehaviorSubject("") } as any);

      expect(await sshImportPromptService.importSshKey("ssh_key")).toEqual(null);
      expect(dialogService.open).toHaveBeenCalled();
    });

    it("passes through error on no password", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementationOnce(() => {
        throw { variant: "UnsupportedKeyType" };
      });

      expect(await sshImportPromptService.importSshKey("ssh_key")).toEqual(null);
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
      dialogService.open.mockReturnValue({ closed: new BehaviorSubject("password") } as any);

      expect(await sshImportPromptService.importSshKey("ssh_key")).toEqual(null);
      expect(i18nService.t).toHaveBeenCalledWith("sshKeyTypeUnsupported");
    });

    it("hands a wrong password failure to the caller without a toast or a second prompt", async () => {
      jest
        .spyOn(sdkInternal, "import_ssh_key")
        .mockClear()
        .mockImplementationOnce(() => {
          throw { variant: "PasswordRequired" };
        })
        .mockImplementationOnce(() => {
          throw { variant: "WrongPassword" };
        });
      dialogService.open.mockReturnValue({ closed: new BehaviorSubject("password") } as any);
      const onFailure = jest.fn();

      expect(await sshImportPromptService.importSshKey("ssh_key", onFailure)).toBeNull();

      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure).toHaveBeenCalledWith("sshKeyWrongPassword");
      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("hands the failure message to the caller when the import fails", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementationOnce(() => {
        throw { variant: "UnsupportedKeyType" };
      });
      const onFailure = jest.fn();

      expect(await sshImportPromptService.importSshKey("ssh_key", onFailure)).toBeNull();

      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure).toHaveBeenCalledWith("sshKeyTypeUnsupported");
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("does not report a failure to the caller when the password prompt is cancelled", async () => {
      jest
        .spyOn(sdkInternal, "import_ssh_key")
        .mockClear()
        .mockImplementationOnce(() => {
          throw { variant: "PasswordRequired" };
        });
      dialogService.open.mockReturnValue({ closed: new BehaviorSubject("") } as any);
      const onFailure = jest.fn();

      expect(await sshImportPromptService.importSshKey("ssh_key", onFailure)).toBeNull();

      expect(onFailure).not.toHaveBeenCalled();
    });

    it("blocks ECDSA key import when SSHecdsa flag is disabled", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(exampleEcdsaKey);
      configService.getFeatureFlag.mockResolvedValue(false);

      expect(await sshImportPromptService.importSshKey("ssh_key")).toBeNull();
      expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.SSHecdsa);
      expect(logService.error).toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
      expect(i18nService.t).toHaveBeenCalledWith("sshKeyTypeNotAvailable");
    });

    it("allows ECDSA key import when SSHecdsa flag is enabled", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(exampleEcdsaKey);
      configService.getFeatureFlag.mockResolvedValue(true);

      expect(await sshImportPromptService.importSshKey("ssh_key")).not.toBeNull();
      expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.SSHecdsa);
      expect(logService.error).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(i18nService.t).not.toHaveBeenCalledWith("sshKeyTypeUnsupported");
    });

    it("blocks post-quantum key import when PostQuantumSshKeys flag is disabled", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(examplePostQuantumKey);
      configService.getFeatureFlag.mockResolvedValue(false);

      expect(await sshImportPromptService.importSshKey("ssh_key")).toBeNull();
      expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.PostQuantumSshKeys);
      expect(logService.error).toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
      expect(i18nService.t).toHaveBeenCalledWith("sshKeyTypeNotAvailable");
    });

    it("allows post-quantum key import when PostQuantumSshKeys flag is enabled", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(examplePostQuantumKey);
      configService.getFeatureFlag.mockResolvedValue(true);

      expect(await sshImportPromptService.importSshKey("ssh_key")).not.toBeNull();
      expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.PostQuantumSshKeys);
      expect(logService.error).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(i18nService.t).not.toHaveBeenCalledWith("sshKeyTypeUnsupported");
    });

    it("does not check SSHecdsa flag for non-ECDSA keys", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(exampleSshKey);

      expect(await sshImportPromptService.importSshKey("ssh_key")).toEqual(exampleSshKeyData);
      expect(configService.getFeatureFlag).not.toHaveBeenCalled();
    });
  });

  describe("outdated format warning", () => {
    test.each([
      "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
      "  \n-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----",
      "-----BEGIN ENCRYPTED PRIVATE KEY-----\nabc\n-----END ENCRYPTED PRIVATE KEY-----",
    ])("warns after importing a legacy format key", async (key) => {
      const result = await sshImportPromptService.importSshKey(key);

      expect(result).not.toBeNull();
      expect(toastService.showToast).toHaveBeenCalledTimes(1);
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "warning",
        title: "",
        message: "sshKeyOutdatedFormatWarning",
      });
    });

    it("does not show a success toast after importing a key", async () => {
      const result = await sshImportPromptService.importSshKey(
        "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----",
      );

      expect(result).not.toBeNull();
      expect(toastService.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success" }),
      );
    });

    it("does not warn for an OpenSSH format key", async () => {
      await sshImportPromptService.importSshKey(
        "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----",
      );

      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("does not warn when a legacy format key fails to import", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementation(() => {
        throw { variant: "Parsing" };
      });

      await sshImportPromptService.importSshKey("-----BEGIN PRIVATE KEY-----\nabc");

      expect(toastService.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ variant: "warning" }),
      );
    });
  });

  describe("empty input", () => {
    test.each(["", "   \n\t"])("reports an empty file for %j", async (key) => {
      const onFailure = jest.fn();

      expect(await sshImportPromptService.importSshKey(key, onFailure)).toBeNull();

      expect(sdkInternal.import_ssh_key).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(onFailure).toHaveBeenCalledWith("sshKeyEmptyFile");
    });

    it("keeps the generic invalid key error for non-empty unparseable input", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementation(() => {
        throw { variant: "Parsing" };
      });

      await sshImportPromptService.importSshKey("garbage");

      expect(i18nService.t).toHaveBeenCalledWith("sshKeyInvalid");
    });
  });

  describe("feature flag gating failures", () => {
    test.each([
      ["ECDSA", exampleEcdsaKey],
      ["post-quantum", examplePostQuantumKey],
    ])("reports sshKeyTypeNotAvailable when the %s flag is off", async (_name, key) => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(key);
      const onFailure = jest.fn();

      expect(await sshImportPromptService.importSshKey("key", onFailure)).toBeNull();

      expect(onFailure).toHaveBeenCalledWith("sshKeyTypeNotAvailable");
    });
  });

  describe("wrong password without a failure handler", () => {
    it("shows the wrong password error toast", async () => {
      jest
        .spyOn(sdkInternal, "import_ssh_key")
        .mockImplementationOnce(() => {
          throw { variant: "PasswordRequired" };
        })
        .mockImplementationOnce(() => {
          throw { variant: "WrongPassword" };
        });
      dialogService.open.mockReturnValue({ closed: new BehaviorSubject("password") } as any);

      expect(await sshImportPromptService.importSshKey("ssh_key")).toBeNull();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: "",
        message: "sshKeyWrongPassword",
      });
    });
  });

  describe("importSshKeyFromClipboard()", () => {
    it("keeps the original invalid key message for unparseable clipboard text", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementation(() => {
        throw { variant: "Parsing" };
      });
      platformUtilsService.readFromClipboard.mockResolvedValue("garbage");

      expect(await sshImportPromptService.importSshKeyFromClipboard()).toBeNull();
      expect(i18nService.t).toHaveBeenCalledWith("invalidSshKey");
      expect(i18nService.t).not.toHaveBeenCalledWith("sshKeyInvalid");
    });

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

    it("blocks ECDSA key import when SSHecdsa flag is disabled", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(exampleEcdsaKey);
      platformUtilsService.readFromClipboard.mockResolvedValue("ecdsa_key");
      configService.getFeatureFlag.mockResolvedValue(false);

      expect(await sshImportPromptService.importSshKeyFromClipboard()).toBeNull();
      expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.SSHecdsa);
      expect(logService.error).toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
      expect(i18nService.t).toHaveBeenCalledWith("sshKeyTypeUnsupported");
    });

    it("allows ECDSA key import when SSHecdsa flag is enabled", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(exampleEcdsaKey);
      platformUtilsService.readFromClipboard.mockResolvedValue("ecdsa_key");
      configService.getFeatureFlag.mockResolvedValue(true);

      expect(await sshImportPromptService.importSshKeyFromClipboard()).not.toBeNull();
      expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.SSHecdsa);
      expect(logService.error).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success" }),
      );
      expect(i18nService.t).not.toHaveBeenCalledWith("sshKeyTypeUnsupported");
    });

    it("blocks post-quantum key import when PostQuantumSshKeys flag is disabled", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(examplePostQuantumKey);
      platformUtilsService.readFromClipboard.mockResolvedValue("mldsa_key");
      configService.getFeatureFlag.mockResolvedValue(false);

      expect(await sshImportPromptService.importSshKeyFromClipboard()).toBeNull();
      expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.PostQuantumSshKeys);
      expect(logService.error).toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
      expect(i18nService.t).toHaveBeenCalledWith("sshKeyTypeUnsupported");
    });

    it("allows post-quantum key import when PostQuantumSshKeys flag is enabled", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(examplePostQuantumKey);
      platformUtilsService.readFromClipboard.mockResolvedValue("mldsa_key");
      configService.getFeatureFlag.mockResolvedValue(true);

      expect(await sshImportPromptService.importSshKeyFromClipboard()).not.toBeNull();
      expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.PostQuantumSshKeys);
      expect(logService.error).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success" }),
      );
      expect(i18nService.t).not.toHaveBeenCalledWith("sshKeyTypeUnsupported");
    });

    it("does not check SSHecdsa flag for non-ECDSA keys", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(exampleSshKey);
      platformUtilsService.readFromClipboard.mockResolvedValue("ssh_key");

      expect(await sshImportPromptService.importSshKeyFromClipboard()).toEqual(exampleSshKeyData);
      expect(configService.getFeatureFlag).not.toHaveBeenCalled();
    });
  });
});
