import { mock } from "jest-mock-extended";

import * as sdkInternal from "@bitwarden/sdk-internal";

import { FeatureFlag } from "../../enums/feature-flag.enum";
import { ConfigService } from "../../platform/abstractions/config/config.service";

import { SshKeyImporter, SshKeyImportError, SshKeyImportFailure } from "./ssh-key-importer";

jest.mock("@bitwarden/sdk-internal");

const ed25519Key = {
  privateKey: "imported_private_key",
  publicKey: "ssh-ed25519 AAAA",
  fingerprint: "SHA256:fingerprint",
} as sdkInternal.SshKeyView;

const ecdsaKey = { ...ed25519Key, publicKey: "ecdsa-sha2-nistp521 AAAA" } as sdkInternal.SshKeyView;

describe("SshKeyImporter", () => {
  const configService = mock<ConfigService>();
  let importer: SshKeyImporter;

  beforeEach(() => {
    jest.resetAllMocks();
    importer = new SshKeyImporter(configService);
  });

  it("returns the key as the SDK re-encodes it", async () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(ed25519Key);

    const view = await importer.import("request_private_key");

    expect(sdkInternal.import_ssh_key).toHaveBeenCalledWith("request_private_key");
    expect(view.privateKey).toBe("imported_private_key");
    expect(view.publicKey).toBe("ssh-ed25519 AAAA");
    expect(view.keyFingerprint).toBe("SHA256:fingerprint");
  });

  it("passes the password to the SDK", async () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(ed25519Key);

    await importer.import("request_private_key", "password");

    expect(sdkInternal.import_ssh_key).toHaveBeenCalledWith("request_private_key", "password");
  });

  it.each(["Parsing", "UnsupportedKeyType", "PasswordRequired", "WrongPassword"])(
    "throws the SDK's %s failure",
    async (variant) => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementation(() => {
        throw { variant };
      });

      await expect(importer.import("key")).rejects.toEqual(new SshKeyImportError(variant as any));
    },
  );

  it("throws Parsing for an unknown SDK error", async () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockImplementation(() => {
      throw new Error("unexpected");
    });

    await expect(importer.import("key")).rejects.toEqual(
      new SshKeyImportError(SshKeyImportFailure.Parsing),
    );
  });

  it("rejects ECDSA keys while the SSHecdsa flag is off", async () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(ecdsaKey);
    configService.getFeatureFlag.mockResolvedValue(false);

    await expect(importer.import("key")).rejects.toEqual(
      new SshKeyImportError(SshKeyImportFailure.EcdsaDisabled),
    );
    expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.SSHecdsa);
  });

  it("imports ECDSA keys while the SSHecdsa flag is on", async () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(ecdsaKey);
    configService.getFeatureFlag.mockResolvedValue(true);

    const view = await importer.import("key");

    expect(view.publicKey).toBe("ecdsa-sha2-nistp521 AAAA");
  });

  it("does not check the flag for non-ECDSA keys", async () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(ed25519Key);

    await importer.import("key");

    expect(configService.getFeatureFlag).not.toHaveBeenCalled();
  });
});
