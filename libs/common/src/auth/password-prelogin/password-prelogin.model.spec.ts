// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { Argon2KdfConfig, PBKDF2KdfConfig } from "@bitwarden/legacy-crypto";
import { PasswordPreloginResponse as SdkPasswordPreloginResponse } from "@bitwarden/sdk-internal";

import { MasterPasswordSalt } from "../../key-management/master-password/types/master-password.types";
import { PreloginSecurityCheckError, UnexpectedServerResponseError } from "../../platform/errors";

import { PasswordPreloginData } from "./password-prelogin.model";
import { PasswordPreloginResponse } from "./password-prelogin.response";

const salt = "user@example.com" as MasterPasswordSalt;

describe("PasswordPreloginData", () => {
  describe("fromResponse", () => {
    it.each([
      {
        description: "PBKDF2",
        response: {
          KdfSettings: {
            KdfType: 0,
            Iterations: PBKDF2KdfConfig.ITERATIONS.defaultValue,
          },
        },
        expected: new PasswordPreloginData(
          new PBKDF2KdfConfig(PBKDF2KdfConfig.ITERATIONS.defaultValue),
          salt,
        ),
      },
      {
        description: "Argon2",
        response: {
          KdfSettings: {
            KdfType: 1,
            Iterations: Argon2KdfConfig.ITERATIONS.defaultValue,
            Memory: Argon2KdfConfig.MEMORY.defaultValue,
            Parallelism: Argon2KdfConfig.PARALLELISM.defaultValue,
          },
        },
        expected: new PasswordPreloginData(
          new Argon2KdfConfig(
            Argon2KdfConfig.ITERATIONS.defaultValue,
            Argon2KdfConfig.MEMORY.defaultValue,
            Argon2KdfConfig.PARALLELISM.defaultValue,
          ),
          salt,
        ),
      },
    ])("maps a $description response to a PasswordPreloginData", ({ response, expected }) => {
      const result = PasswordPreloginData.fromResponse(
        new PasswordPreloginResponse(response),
        salt,
      );

      expect(result).toEqual(expected);
    });

    it("uses the salt it is given, not the salt in the response", () => {
      const result = PasswordPreloginData.fromResponse(
        new PasswordPreloginResponse({
          KdfSettings: { KdfType: 0, Iterations: PBKDF2KdfConfig.ITERATIONS.defaultValue },
          Salt: "server-salt",
        }),
        salt,
      );

      expect(result.salt).toBe(salt);
    });

    it("does not normalize the salt", () => {
      // LegacyCompatKeyService.makeMasterKey trims and lower-cases the salt before deriving, so
      // the model hands over exactly what it was given.
      const unnormalized = "  MiXeD.Case@Example.Com  " as MasterPasswordSalt;

      const result = PasswordPreloginData.fromResponse(
        new PasswordPreloginResponse({
          KdfSettings: { KdfType: 0, Iterations: PBKDF2KdfConfig.ITERATIONS.defaultValue },
        }),
        unnormalized,
      );

      expect(result.salt).toBe(unnormalized);
    });

    it("maps a camelCase response, matching the casing the server actually serializes", () => {
      const result = PasswordPreloginData.fromResponse(
        new PasswordPreloginResponse({
          kdfSettings: { kdfType: 0, iterations: PBKDF2KdfConfig.ITERATIONS.defaultValue },
        }),
        salt,
      );

      expect(result).toEqual(
        new PasswordPreloginData(
          new PBKDF2KdfConfig(PBKDF2KdfConfig.ITERATIONS.defaultValue),
          salt,
        ),
      );
    });

    // Pre-login downgrade guard. A server offering sub-minimum KDF settings would make the
    // master password cheap to brute force, so mapping must reject before any derivation.
    it.each([
      {
        description: "PBKDF2 iterations below minimum",
        response: {
          KdfSettings: { KdfType: 0, Iterations: PBKDF2KdfConfig.PRELOGIN_ITERATIONS_MIN - 1 },
        },
        expectedError: new RegExp(
          `PBKDF2 iterations must be at least ${PBKDF2KdfConfig.PRELOGIN_ITERATIONS_MIN}`,
        ),
      },
      {
        description: "Argon2 iterations below minimum",
        response: {
          KdfSettings: {
            KdfType: 1,
            Iterations: Argon2KdfConfig.PRELOGIN_ITERATIONS_MIN - 1,
            Memory: Argon2KdfConfig.MEMORY.defaultValue,
            Parallelism: Argon2KdfConfig.PARALLELISM.defaultValue,
          },
        },
        expectedError: new RegExp(
          `Argon2 iterations must be at least ${Argon2KdfConfig.PRELOGIN_ITERATIONS_MIN}`,
        ),
      },
      {
        description: "Argon2 memory below minimum",
        response: {
          KdfSettings: {
            KdfType: 1,
            Iterations: Argon2KdfConfig.ITERATIONS.defaultValue,
            Memory: Argon2KdfConfig.PRELOGIN_MEMORY_MIN - 1,
            Parallelism: Argon2KdfConfig.PARALLELISM.defaultValue,
          },
        },
        expectedError: new RegExp(
          `Argon2 memory must be at least ${Argon2KdfConfig.PRELOGIN_MEMORY_MIN} MiB`,
        ),
      },
      {
        description: "Argon2 parallelism below minimum",
        response: {
          KdfSettings: {
            KdfType: 1,
            Iterations: Argon2KdfConfig.ITERATIONS.defaultValue,
            Memory: Argon2KdfConfig.MEMORY.defaultValue,
            Parallelism: Argon2KdfConfig.PRELOGIN_PARALLELISM_MIN - 1,
          },
        },
        expectedError: new RegExp(
          `Argon2 parallelism must be at least ${Argon2KdfConfig.PRELOGIN_PARALLELISM_MIN}`,
        ),
      },
    ])("throws for $description", ({ response, expectedError }) => {
      const act = () =>
        PasswordPreloginData.fromResponse(new PasswordPreloginResponse(response), salt);
      expect(act).toThrow(expectedError);
      expect(act).toThrow(PreloginSecurityCheckError);
    });

    it("throws when the response omits KdfSettings entirely", () => {
      expect(() => new PasswordPreloginResponse({})).toThrow(
        "KDF config response does not contain a valid KDF type",
      );
      expect(() => new PasswordPreloginResponse({})).toThrow(UnexpectedServerResponseError);
    });

    it("throws an UnexpectedServerResponseError when the body isn't JSON", () => {
      expect(() => new PasswordPreloginResponse(undefined)).toThrow(UnexpectedServerResponseError);
    });
  });

  describe("fromSdk", () => {
    const sdkResponse = (kdf: SdkPasswordPreloginResponse["kdf"]): SdkPasswordPreloginResponse => ({
      kdf,
      salt,
    });

    it.each([
      {
        description: "PBKDF2",
        kdf: { pBKDF2: { iterations: PBKDF2KdfConfig.ITERATIONS.defaultValue } },
        expected: new PBKDF2KdfConfig(PBKDF2KdfConfig.ITERATIONS.defaultValue),
      },
      {
        description: "Argon2",
        kdf: {
          argon2id: {
            iterations: Argon2KdfConfig.ITERATIONS.defaultValue,
            memory: Argon2KdfConfig.MEMORY.defaultValue,
            parallelism: Argon2KdfConfig.PARALLELISM.defaultValue,
          },
        },
        expected: new Argon2KdfConfig(
          Argon2KdfConfig.ITERATIONS.defaultValue,
          Argon2KdfConfig.MEMORY.defaultValue,
          Argon2KdfConfig.PARALLELISM.defaultValue,
        ),
      },
    ])("maps a $description response to a PasswordPreloginData", ({ kdf, expected }) => {
      const result = PasswordPreloginData.fromSdk(sdkResponse(kdf));

      expect(result).toEqual(new PasswordPreloginData(expected, salt));
    });

    it("does not normalize the salt", () => {
      // LegacyCompatKeyService.makeMasterKey trims and lower-cases the salt before deriving, so
      // the model hands over exactly what the SDK returned.
      const unnormalized = "  MiXeD.Case@Example.Com  ";

      const result = PasswordPreloginData.fromSdk({
        kdf: { pBKDF2: { iterations: PBKDF2KdfConfig.ITERATIONS.defaultValue } },
        salt: unnormalized,
      });

      expect(result.salt).toBe(unnormalized);
    });

    // The SDK types the salt as non-null. A missing one would otherwise reach makeMasterKey,
    // which calls .trim() on it and crashes login.
    it.each([
      { description: "null", missingSalt: null },
      { description: "undefined", missingSalt: undefined },
    ])("throws when the SDK salt is $description", ({ missingSalt }) => {
      const response = {
        kdf: { pBKDF2: { iterations: PBKDF2KdfConfig.ITERATIONS.defaultValue } },
        salt: missingSalt,
      } as unknown as SdkPasswordPreloginResponse;

      expect(() => PasswordPreloginData.fromSdk(response)).toThrow(
        "A salt is required to derive the master key.",
      );
      expect(() => PasswordPreloginData.fromSdk(response)).toThrow(UnexpectedServerResponseError);
    });

    // Pre-login downgrade guard. A server offering sub-minimum KDF settings would make the
    // master password cheap to brute force, so mapping must reject before any derivation.
    it.each([
      {
        description: "PBKDF2 iterations below minimum",
        kdf: { pBKDF2: { iterations: PBKDF2KdfConfig.PRELOGIN_ITERATIONS_MIN - 1 } },
        expectedError: new RegExp(
          `PBKDF2 iterations must be at least ${PBKDF2KdfConfig.PRELOGIN_ITERATIONS_MIN}`,
        ),
      },
      {
        description: "Argon2 iterations below minimum",
        kdf: {
          argon2id: {
            iterations: Argon2KdfConfig.PRELOGIN_ITERATIONS_MIN - 1,
            memory: Argon2KdfConfig.MEMORY.defaultValue,
            parallelism: Argon2KdfConfig.PARALLELISM.defaultValue,
          },
        },
        expectedError: new RegExp(
          `Argon2 iterations must be at least ${Argon2KdfConfig.PRELOGIN_ITERATIONS_MIN}`,
        ),
      },
      {
        description: "Argon2 memory below minimum",
        kdf: {
          argon2id: {
            iterations: Argon2KdfConfig.ITERATIONS.defaultValue,
            memory: Argon2KdfConfig.PRELOGIN_MEMORY_MIN - 1,
            parallelism: Argon2KdfConfig.PARALLELISM.defaultValue,
          },
        },
        expectedError: new RegExp(
          `Argon2 memory must be at least ${Argon2KdfConfig.PRELOGIN_MEMORY_MIN} MiB`,
        ),
      },
      {
        description: "Argon2 parallelism below minimum",
        kdf: {
          argon2id: {
            iterations: Argon2KdfConfig.ITERATIONS.defaultValue,
            memory: Argon2KdfConfig.MEMORY.defaultValue,
            parallelism: Argon2KdfConfig.PRELOGIN_PARALLELISM_MIN - 1,
          },
        },
        expectedError: new RegExp(
          `Argon2 parallelism must be at least ${Argon2KdfConfig.PRELOGIN_PARALLELISM_MIN}`,
        ),
      },
    ])("throws for $description", ({ kdf, expectedError }) => {
      expect(() => PasswordPreloginData.fromSdk(sdkResponse(kdf))).toThrow(expectedError);
      expect(() => PasswordPreloginData.fromSdk(sdkResponse(kdf))).toThrow(
        PreloginSecurityCheckError,
      );
    });

    it("throws an UnexpectedServerResponseError for an unknown KDF variant", () => {
      const act = () =>
        PasswordPreloginData.fromSdk(
          sdkResponse({ unknown: {} } as unknown as SdkPasswordPreloginResponse["kdf"]),
        );
      expect(act).toThrow("Unsupported KDF type");
      expect(act).toThrow(UnexpectedServerResponseError);
    });
  });
});
