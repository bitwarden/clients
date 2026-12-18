import { MockProxy, mock } from "jest-mock-extended";

import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DialogService, ToastService } from "@bitwarden/components";
import * as sdkInternal from "@bitwarden/sdk-internal";

import { DefaultSshImportPromptService } from "./default-ssh-import-prompt.service";

jest.mock("@bitwarden/sdk-internal");

const parsedKey = {
  privateKey: "private_key",
  publicKey: "ssh-ed25519 AAAA...",
  fingerprint: "key_fingerprint",
} as sdkInternal.SshKeyView;

describe("DefaultSshImportPromptService import feedback", () => {
  let service: DefaultSshImportPromptService;
  let toastService: MockProxy<ToastService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let i18nService: MockProxy<I18nService>;
  let configService: MockProxy<ConfigService>;

  beforeEach(() => {
    toastService = mock<ToastService>();
    platformUtilsService = mock<PlatformUtilsService>();
    i18nService = mock<I18nService>();
    configService = mock<ConfigService>();

    i18nService.t.mockImplementation((key) => key);
    configService.getFeatureFlag.mockResolvedValue(false);
    jest.spyOn(sdkInternal, "import_ssh_key").mockReset().mockReturnValue(parsedKey);

    service = new DefaultSshImportPromptService(
      mock<DialogService>(),
      toastService,
      platformUtilsService,
      i18nService,
      configService,
      mock<LogService>(),
    );
  });

  describe("outdated format warning", () => {
    test.each([
      "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
      "  \n-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----",
      "-----BEGIN ENCRYPTED PRIVATE KEY-----\nabc\n-----END ENCRYPTED PRIVATE KEY-----",
    ])("warns after importing a legacy format key", async (key) => {
      const result = await service.importSshKey(key);

      expect(result).not.toBeNull();
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        title: "",
        message: "sshKeyImported",
      });
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "warning",
        title: "",
        message: "sshKeyOutdatedFormatWarning",
      });
    });

    it("does not warn for an OpenSSH format key", async () => {
      await service.importSshKey(
        "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----",
      );

      expect(toastService.showToast).toHaveBeenCalledTimes(1);
      expect(toastService.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ variant: "warning" }),
      );
    });

    it("does not warn when a legacy format key fails to import", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementation(() => {
        throw { variant: "Parsing" };
      });

      await service.importSshKey("-----BEGIN PRIVATE KEY-----\nabc");

      expect(toastService.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ variant: "warning" }),
      );
    });
  });

  describe("empty input", () => {
    test.each(["", "   \n\t"])("reports an empty file for %j", async (key) => {
      const onFailure = jest.fn();

      expect(await service.importSshKey(key, onFailure)).toBeNull();

      expect(sdkInternal.import_ssh_key).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(onFailure).toHaveBeenCalledWith("sshKeyEmptyFile");
    });

    test.each(["", "  \n"])("reports an empty clipboard for %j", async (text) => {
      platformUtilsService.readFromClipboard.mockResolvedValue(text);
      const onFailure = jest.fn();

      expect(await service.importSshKeyFromClipboard(onFailure)).toBeNull();

      expect(sdkInternal.import_ssh_key).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(onFailure).toHaveBeenCalledWith("sshKeyEmptyClipboard");
    });

    it("keeps the generic invalid key error for non-empty unparseable input", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementation(() => {
        throw { variant: "Parsing" };
      });

      await service.importSshKey("garbage");

      expect(i18nService.t).toHaveBeenCalledWith("invalidSshKey");
    });
  });

  describe("ECDSA gating", () => {
    it("reports sshKeyTypeNotAvailable when the flag is off", async () => {
      jest
        .spyOn(sdkInternal, "import_ssh_key")
        .mockReturnValue({ ...parsedKey, publicKey: "ecdsa-sha2-nistp256 AAAA..." });
      const onFailure = jest.fn();

      expect(await service.importSshKey("key", onFailure)).toBeNull();

      expect(onFailure).toHaveBeenCalledWith("sshKeyTypeNotAvailable");
    });
  });
});
