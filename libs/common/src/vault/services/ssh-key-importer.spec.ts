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

  beforeEach(async () => {
    jest.resetAllMocks();
    configService.getFeatureFlag.mockResolvedValue(true);
    importer = new SshKeyImporter(configService);
    await importer.loadFeatureFlags();
  });

  it("throws if the feature flags were not loaded", () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(ed25519Key);

    expect(() => new SshKeyImporter(configService).import("key")).toThrow(
      "Call loadFeatureFlags before import",
    );
  });

  it("returns the key as the SDK re-encodes it", () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(ed25519Key);

    const view = importer.import("request_private_key");

    expect(sdkInternal.import_ssh_key).toHaveBeenCalledWith("request_private_key");
    expect(view.privateKey).toBe("imported_private_key");
    expect(view.publicKey).toBe("ssh-ed25519 AAAA");
    expect(view.keyFingerprint).toBe("SHA256:fingerprint");
  });

  it("passes the password to the SDK", () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(ed25519Key);

    importer.import("request_private_key", "password");

    expect(sdkInternal.import_ssh_key).toHaveBeenCalledWith("request_private_key", "password");
  });

  it.each(["Parsing", "UnsupportedKeyType", "PasswordRequired", "WrongPassword"])(
    "throws the SDK's %s failure",
    (variant) => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementation(() => {
        throw { variant };
      });

      expect(() => importer.import("key")).toThrow(new SshKeyImportError(variant as any));
    },
  );

  it("throws Parsing for an unknown SDK error", () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockImplementation(() => {
      throw new Error("unexpected");
    });

    expect(() => importer.import("key")).toThrow(
      new SshKeyImportError(SshKeyImportFailure.Parsing),
    );
  });

  it("rejects ECDSA keys while the SSHecdsa flag is off", async () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(ecdsaKey);
    configService.getFeatureFlag.mockResolvedValue(false);
    await importer.loadFeatureFlags();

    expect(() => importer.import("key")).toThrow(
      new SshKeyImportError(SshKeyImportFailure.EcdsaDisabled),
    );
    expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.SSHecdsa);
  });

  it("imports ECDSA keys while the SSHecdsa flag is on", () => {
    jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(ecdsaKey);

    const view = importer.import("key");

    expect(view.publicKey).toBe("ecdsa-sha2-nistp521 AAAA");
  });
});
