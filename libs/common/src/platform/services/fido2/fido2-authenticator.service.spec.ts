import { TextEncoder } from "util";

import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { SdkRandomNumberClient } from "@bitwarden/sdk-internal";

import { mockAccountServiceWith, mockAccountInfoWith } from "../../../../spec";
import { Account } from "../../../auth/abstractions/account.service";
import { CipherId, UserId } from "../../../types/guid";
import { CipherService, EncryptionContext } from "../../../vault/abstractions/cipher.service";
import { RevealedCipherService } from "../../../vault/abstractions/revealed-cipher.service";
import { SyncService } from "../../../vault/abstractions/sync/sync.service.abstraction";
import { CipherRepromptType } from "../../../vault/enums/cipher-reprompt-type";
import { CipherType } from "../../../vault/enums/cipher-type";
import { CipherData } from "../../../vault/models/data/cipher.data";
import { Cipher } from "../../../vault/models/domain/cipher";
import { CipherView } from "../../../vault/models/view/cipher.view";
import { Fido2CredentialView } from "../../../vault/models/view/fido2-credential.view";
import { LoginView } from "../../../vault/models/view/login.view";
import { ConfigService } from "../../abstractions/config/config.service";
import {
  Fido2AlgorithmIdentifier,
  Fido2AuthenticatorErrorCode,
  Fido2AuthenticatorGetAssertionParams,
  Fido2AuthenticatorMakeCredentialsParams,
} from "../../abstractions/fido2/fido2-authenticator.service.abstraction";
import {
  Fido2UserInterfaceService,
  Fido2UserInterfaceSession,
  NewCredentialParams,
} from "../../abstractions/fido2/fido2-user-interface.service.abstraction";
import { SdkLoadService } from "../../abstractions/sdk/sdk-load.service";
import { Utils } from "../../misc/utils";

import { CBOR } from "./cbor";
import { parseCredentialId } from "./credential-id-utils";
import { AAGUID, Fido2AuthenticatorService } from "./fido2-authenticator.service";
import { Fido2Utils } from "./fido2-utils";

type ParentWindowReference = string;

const RpId = "bitwarden.com";
/** COSE algorithm identifier that is not registered. */
const UnsupportedAlgorithm = 9001;

/**
 * A fixed P-384 private key and its COSE_Key encoding
 * {1: 2 (EC2), 3: -35 (ES384), -1: 2 (P-384), -2: x, -3: y, -4: d} in CTAP2 canonical CBOR.
 */
const P384TestVector = {
  jwk: {
    kty: "EC",
    crv: "P-384",
    x: "Hi375a8zwwRAH81AUIJ_66S-P4WV9p7Uu_obKRqxmJ_9pcENf1XUi4-8-BGk7wq4",
    y: "JCvZAbFJWwc05veOgOcZMYe5_4F1heGhNmreW_aNMKdbjIRj3kyJFf1iEhj-BpD3",
    d: "enyVZuCu8HHcbndvRqgCyULmKwC8O3jAB9Qu0KdE8NotEziGjoqGmECYyH21wFGA",
  },
  coseComponents: {
    x: "1e2dfbe5af33c304401fcd4050827feba4be3f8595f69ed4bbfa1b291ab1989ffda5c10d7f55d48b8fbcf811a4ef0ab8",
    y: "242bd901b1495b0734e6f78e80e7193187b9ff817585e1a1366ade5bf68d30a75b8c8463de4c8915fd621218fe0690f7",
    d: "7a7c9566e0aef071dc6e776f46a802c942e62b00bc3b78c007d42ed0a744f0da2d1338868e8a86984098c87db5c05180",
  },
  coseKey:
    "a6010203382220022158301e2dfbe5af33c304401fcd4050827feba4be3f8595f69ed4bbfa1b291ab1989ffda5c10d7f55d48b8fbcf811a4ef0ab8225830242bd901b1495b0734e6f78e80e7193187b9ff817585e1a1366ade5bf68d30a75b8c8463de4c8915fd621218fe0690f72358307a7c9566e0aef071dc6e776f46a802c942e62b00bc3b78c007d42ed0a744f0da2d1338868e8a86984098c87db5c05180",
};

describe("FidoAuthenticatorService", () => {
  const userId = "testId" as UserId;
  const activeAccountSubject = new BehaviorSubject<Account | null>({
    id: userId,
    ...mockAccountInfoWith({
      email: "test@example.com",
      name: "Test User",
    }),
  });

  let cipherService!: MockProxy<CipherService>;
  let userInterface!: MockProxy<Fido2UserInterfaceService<ParentWindowReference>>;
  let userInterfaceSession!: MockProxy<Fido2UserInterfaceSession>;
  let syncService!: MockProxy<SyncService>;
  let revealedCipherService!: MockProxy<RevealedCipherService>;
  let configService!: MockProxy<ConfigService>;
  let authenticator!: Fido2AuthenticatorService<ParentWindowReference>;
  let windowReference!: ParentWindowReference;

  /** Serves `ciphers` as the live leased views. */
  const serveLeased = (ciphers: CipherView[]) => {
    const views = new Map(ciphers.map((cipher) => [cipher.id as CipherId, cipher]));
    revealedCipherService.revealed$.mockReturnValue(of(views));
    revealedCipherService.get.mockImplementation((_userId, id) => views.get(id));
  };

  /** Serves `ciphers` as the vault: its list views, and lookups by id. */
  const serveCiphers = (ciphers: CipherView[]) => {
    cipherService.cipherListViews$.mockReturnValue(of(ciphers));
    cipherService.getAllDecryptedForIds.mockImplementation(async (_userId, ids) =>
      ciphers.filter((cipher) => ids.includes(cipher.id)),
    );
  };

  beforeEach(async () => {
    cipherService = mock<CipherService>();
    userInterface = mock<Fido2UserInterfaceService<ParentWindowReference>>();
    userInterfaceSession = mock<Fido2UserInterfaceSession>();
    userInterface.newSession.mockResolvedValue(userInterfaceSession);
    syncService = mock<SyncService>({
      activeUserLastSync$: () => of(new Date()),
    });
    revealedCipherService = mock<RevealedCipherService>();
    serveLeased([]);
    configService = mock<ConfigService>();
    configService.getFeatureFlag.mockResolvedValue(true);
    const accountService = mockAccountServiceWith("testId" as UserId);
    authenticator = new Fido2AuthenticatorService(
      cipherService,
      userInterface,
      syncService,
      accountService,
      revealedCipherService,
      configService,
    );
    windowReference = Utils.newGuid();
    accountService.activeAccount$ = activeAccountSubject;

    // SdkRandomNumberClient is backed by WASM and is not initialized in jest. stub the
    // GUID generator so createKeyView() can run without loading the module.
    (SdkLoadService as any).Ready = jest.fn().mockResolvedValue(true);
    jest
      .spyOn(SdkRandomNumberClient.prototype, "gen_uuid")
      .mockImplementation(() => Utils.newGuid());
  });

  describe("makeCredential", () => {
    let invalidParams!: InvalidParams;

    beforeEach(async () => {
      invalidParams = await createInvalidParams();
    });

    describe("invalid input parameters", () => {
      // Spec: Check if at least one of the specified combinations of PublicKeyCredentialType and cryptographic parameters in credTypesAndPubKeyAlgs is supported. If not, return an error code equivalent to "NotSupportedError" and terminate the operation.
      it("should throw error when input does not contain any supported algorithms", async () => {
        const result = async () =>
          await authenticator.makeCredential(invalidParams.unsupportedAlgorithm, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.NotSupported);
      });

      it("should throw error when requireResidentKey has invalid value", async () => {
        const result = async () =>
          await authenticator.makeCredential(invalidParams.invalidRk, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.Unknown);
      });

      it("should throw error when requireUserVerification has invalid value", async () => {
        const result = async () =>
          await authenticator.makeCredential(invalidParams.invalidUv, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.Unknown);
      });

      /**
       * Spec: If requireUserVerification is true and the authenticator cannot perform user verification, return an error code equivalent to "ConstraintError" and terminate the operation.
       * Deviation: User verification is checked before checking for excluded credentials
       **/
      /** TODO: This test should only be activated if we disable support for user verification */
      it.skip("should throw error if requireUserVerification is set to true", async () => {
        const params = await createParams({ requireUserVerification: true });

        const result = async () => await authenticator.makeCredential(params, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.Constraint);
      });

      it("should not request confirmation from user", async () => {
        userInterfaceSession.confirmNewCredential.mockResolvedValue({
          cipherId: "75280e7e-a72e-4d6c-bf1e-d37238352f9b",
          userVerified: false,
        });
        const invalidParams = await createInvalidParams();

        for (const p of Object.values(invalidParams)) {
          try {
            await authenticator.makeCredential(p, windowReference);
            // eslint-disable-next-line no-empty
          } catch {}
        }
        expect(userInterfaceSession.confirmNewCredential).not.toHaveBeenCalled();
      });
    });

    describe.skip("when extensions parameter is present", () => undefined);

    describe("vault contains excluded credential", () => {
      let excludedCipher: CipherView;
      let params: Fido2AuthenticatorMakeCredentialsParams;

      beforeEach(async () => {
        excludedCipher = createCipherView(
          { type: CipherType.Login },
          { credentialId: Utils.newGuid() },
        );
        params = await createParams({
          excludeCredentialDescriptorList: [
            {
              id: parseCredentialId(excludedCipher.login.fido2Credentials[0].credentialId),
              type: "public-key",
            },
          ],
        });
        cipherService.get.mockImplementation(async (id) =>
          id === excludedCipher.id ? ({} as any) : undefined,
        );
        serveCiphers([excludedCipher]);
        cipherService.decrypt.mockResolvedValue(excludedCipher);
      });

      /**
       * Spec: collect an authorization gesture confirming user consent for creating a new credential.
       * Deviation: Consent is not asked and the user is simply informed of the situation.
       **/
      it("should inform user", async () => {
        userInterfaceSession.informExcludedCredential.mockResolvedValue();

        try {
          await authenticator.makeCredential(params, windowReference);
          // eslint-disable-next-line no-empty
        } catch {}

        expect(userInterfaceSession.informExcludedCredential).toHaveBeenCalled();
      });

      /** Spec: return an error code equivalent to "NotAllowedError" and terminate the operation. */
      it("should throw error", async () => {
        userInterfaceSession.informExcludedCredential.mockResolvedValue();

        const result = async () => await authenticator.makeCredential(params, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.NotAllowed);
      });

      /** Deviation: Organization ciphers are not checked against excluded credentials, even if the user has access to them. */
      it("should not inform user of duplication when the excluded credential belongs to an organization", async () => {
        userInterfaceSession.informExcludedCredential.mockResolvedValue();
        excludedCipher.organizationId = "someOrganizationId";

        try {
          await authenticator.makeCredential(params, windowReference);
          // eslint-disable-next-line no-empty
        } catch {}

        expect(userInterfaceSession.informExcludedCredential).not.toHaveBeenCalled();
      });

      it("should not inform user of duplication when input data does not pass checks", async () => {
        userInterfaceSession.informExcludedCredential.mockResolvedValue();
        const invalidParams = await createInvalidParams();

        for (const p of Object.values(invalidParams)) {
          try {
            await authenticator.makeCredential(p, windowReference);
            // eslint-disable-next-line no-empty
          } catch {}
        }
        expect(userInterfaceSession.informExcludedCredential).not.toHaveBeenCalled();
      });

      it.todo(
        "should not throw error if the excluded credential has been marked as deleted in the vault",
      );
    });

    describe("credential creation", () => {
      let existingCipher: CipherView;
      let params: Fido2AuthenticatorMakeCredentialsParams;

      beforeEach(async () => {
        existingCipher = createCipherView({ type: CipherType.Login });
        params = await createParams({ requireResidentKey: false });

        cipherService.ciphers$.mockImplementation((userId: UserId) =>
          of({ [existingCipher.id as CipherId]: {} as CipherData }),
        );

        serveCiphers([existingCipher]);
        cipherService.decrypt.mockResolvedValue(existingCipher);
      });

      /**
       * Spec: Collect an authorization gesture confirming user consent for creating a new credential. The prompt for the authorization gesture is shown by the authenticator if it has its own output capability. The prompt SHOULD display rpEntity.id, rpEntity.name, userEntity.name and userEntity.displayName, if possible.
       * Deviation: Only `rpEntity.name` and `userEntity.name` is shown.
       * */
      for (const userVerification of [true, false]) {
        it(`should request confirmation from user when user verification is ${userVerification}`, async () => {
          params.requireUserVerification = userVerification;
          userInterfaceSession.confirmNewCredential.mockResolvedValue({
            cipherId: existingCipher.id,
            userVerified: userVerification,
          });

          await authenticator.makeCredential(params, windowReference);

          expect(userInterfaceSession.confirmNewCredential).toHaveBeenCalledWith({
            credentialName: params.rpEntity.name,
            userName: params.userEntity.name,
            userHandle: Fido2Utils.arrayToString(params.userEntity.id),
            userVerification,
            rpId: params.rpEntity.id,
          } as NewCredentialParams);
        });
      }

      it("should save credential to vault if request confirmed by user", async () => {
        userInterfaceSession.confirmNewCredential.mockResolvedValue({
          cipherId: existingCipher.id,
          userVerified: false,
        });

        await authenticator.makeCredential(params, windowReference);

        const savedCipher = cipherService.updateWithServer.mock.lastCall?.[0];
        const actualUserId = cipherService.updateWithServer.mock.lastCall?.[1];
        expect(actualUserId).toEqual(userId);
        expect(savedCipher).toEqual(
          expect.objectContaining({
            type: CipherType.Login,
            name: existingCipher.name,

            login: expect.objectContaining({
              fido2Credentials: [
                expect.objectContaining({
                  credentialId: expect.anything(),
                  keyType: "public-key",
                  keyAlgorithm: "ECDSA",
                  keyCurve: "P-256",
                  rpId: params.rpEntity.id,
                  rpName: params.rpEntity.name,
                  userHandle: Fido2Utils.arrayToString(params.userEntity.id),
                  userName: params.userEntity.name,
                  counter: 0,
                  userDisplayName: params.userEntity.displayName,
                  discoverable: false,
                }),
              ],
            }),
          }),
        );
      });

      /** Spec: If the user does not consent or if user verification fails, return an error code equivalent to "NotAllowedError" and terminate the operation. */
      it("should throw error if user denies creation request", async () => {
        userInterfaceSession.confirmNewCredential.mockResolvedValue({
          cipherId: undefined,
          userVerified: false,
        });
        const params = await createParams();

        const result = async () => await authenticator.makeCredential(params, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.NotAllowed);
      });

      it("should throw error if user verification fails and cipher requires reprompt", async () => {
        params.requireUserVerification = false;
        userInterfaceSession.confirmNewCredential.mockResolvedValue({
          cipherId: existingCipher.id,
          userVerified: false,
        });
        const encryptedCipher = { ...existingCipher, reprompt: CipherRepromptType.Password };
        cipherService.get.mockResolvedValue(encryptedCipher as unknown as Cipher);

        cipherService.decrypt.mockResolvedValue({
          ...existingCipher,
          reprompt: CipherRepromptType.Password,
        } as unknown as CipherView);

        const result = async () => await authenticator.makeCredential(params, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.Unknown);
      });

      /** Spec: If any error occurred while creating the new credential object, return an error code equivalent to "UnknownError" and terminate the operation. */
      it("should throw unknown error if creation fails", async () => {
        const encryptedCipher = Symbol();
        userInterfaceSession.confirmNewCredential.mockResolvedValue({
          cipherId: existingCipher.id,
          userVerified: false,
        });
        cipherService.encrypt.mockResolvedValue(encryptedCipher as unknown as EncryptionContext);
        cipherService.updateWithServer.mockRejectedValue(new Error("Internal error"));

        const result = async () => await authenticator.makeCredential(params, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.Unknown);
      });
    });

    describe(`attestation of new credential`, () => {
      const cipherId = "75280e7e-a72e-4d6c-bf1e-d37238352f9b";
      const credentialId = "52217b91-73f1-4fea-b3f2-54a7959fd5aa";
      const credentialIdBytes = new Uint8Array([
        0x52, 0x21, 0x7b, 0x91, 0x73, 0xf1, 0x4f, 0xea, 0xb3, 0xf2, 0x54, 0xa7, 0x95, 0x9f, 0xd5,
        0xaa,
      ]);
      let params: Fido2AuthenticatorMakeCredentialsParams;

      beforeEach(async () => {
        const cipher = createCipherView({ id: cipherId, type: CipherType.Login });
        params = await createParams();
        userInterfaceSession.confirmNewCredential.mockResolvedValue({
          cipherId,
          userVerified: false,
        });
        cipherService.ciphers$.mockImplementation((userId: UserId) =>
          of({ [cipher.id as CipherId]: {} as CipherData }),
        );

        serveCiphers([await cipher]);
        cipherService.decrypt.mockResolvedValue(cipher);
        cipherService.createWithServer.mockImplementation(async (cipherView, _userId) => {
          cipherView.id = cipherId;
          return cipher;
        });
        cipherService.updateWithServer.mockImplementation(async (cipherView, _userId) => {
          cipherView.id = cipherId;
          cipherView.login.fido2Credentials[0].credentialId = credentialId; // Replace id for testability
          return cipherView;
        });
      });

      it("should return attestation object", async () => {
        const result = await authenticator.makeCredential(params, windowReference);

        const attestationObject = CBOR.decode(
          Fido2Utils.bufferSourceToUint8Array(result.attestationObject).buffer,
        );

        const encAuthData: Uint8Array = attestationObject.authData;
        const rpIdHash = encAuthData.slice(0, 32);
        const flags = encAuthData.slice(32, 33);
        const counter = encAuthData.slice(33, 37);
        const aaguid = encAuthData.slice(37, 53);
        const credentialIdLength = encAuthData.slice(53, 55);
        const credentialId = encAuthData.slice(55, 71);
        // Unsure how to test public key
        // const publicKey = encAuthData.slice(87);

        expect(encAuthData.length).toBe(71 + 77);
        expect(attestationObject.fmt).toBe("none");
        expect(attestationObject.attStmt).toEqual({});
        expect(rpIdHash).toEqual(
          new Uint8Array([
            0x22, 0x6b, 0xb3, 0x92, 0x02, 0xff, 0xf9, 0x22, 0xdc, 0x74, 0x05, 0xcd, 0x28, 0xa8,
            0x34, 0x5a, 0xc4, 0xf2, 0x64, 0x51, 0xd7, 0x3d, 0x0b, 0x40, 0xef, 0xf3, 0x1d, 0xc1,
            0xd0, 0x5c, 0x3d, 0xc3,
          ]),
        );
        expect(flags).toEqual(new Uint8Array([0b01011001])); // UP = true, AT = true, BE = true, BS = true
        expect(counter).toEqual(new Uint8Array([0, 0, 0, 0])); // 0 because of new counter
        expect(aaguid).toEqual(AAGUID);
        expect(credentialIdLength).toEqual(new Uint8Array([0, 16])); // 16 bytes because we're using GUIDs
        expect(credentialId).toEqual(credentialIdBytes);
      });
    });

    describe("ECDSA algorithms", () => {
      const cipherId = "75280e7e-a72e-4d6c-bf1e-d37238352f9b";
      let savedCipher: CipherView;

      beforeEach(() => {
        const cipher = createCipherView({ id: cipherId, type: CipherType.Login });
        userInterfaceSession.confirmNewCredential.mockResolvedValue({
          cipherId,
          userVerified: false,
        });
        cipherService.ciphers$.mockImplementation(() =>
          of({ [cipher.id as CipherId]: {} as CipherData }),
        );
        serveCiphers([cipher]);
        cipherService.decrypt.mockResolvedValue(cipher);
        cipherService.updateWithServer.mockImplementation(async (cipherView) => {
          savedCipher = cipherView;
          return cipherView;
        });
      });

      describe("when p384-passkeys is off", () => {
        beforeEach(() => {
          configService.getFeatureFlag.mockResolvedValue(false);
        });

        it("should not create ES384 credentials", async () => {
          const params = await createParams({
            credTypesAndPubKeyAlgs: [{ alg: Fido2AlgorithmIdentifier.ES384, type: "public-key" }],
          });

          const result = async () => await authenticator.makeCredential(params, windowReference);

          await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.NotSupported);
        });

        it("should fall back to the next requested algorithm", async () => {
          const params = await createParams({
            credTypesAndPubKeyAlgs: [
              { alg: Fido2AlgorithmIdentifier.ES384, type: "public-key" },
              { alg: Fido2AlgorithmIdentifier.ES256, type: "public-key" },
            ],
          });

          const result = await authenticator.makeCredential(params, windowReference);

          expect(result.publicKeyAlgorithm).toBe(Fido2AlgorithmIdentifier.ES256);
        });

        it("should sign with an existing P-384 credential", async () => {
          const keyPair = await crypto.subtle.generateKey(
            { name: "ECDSA", namedCurve: "P-384" },
            true,
            ["sign", "verify"],
          );
          const keyValue = Fido2Utils.arrayToString(
            new Uint8Array(await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)),
          );
          const credentialId = Utils.newGuid();
          serveCiphers([
            createCipherView(
              { type: CipherType.Login },
              { credentialId, keyCurve: "P-384", keyValue },
            ),
          ]);
          const clientDataHash = await createClientDataHash();

          const assertion = await authenticator.getAssertion(
            {
              rpId: RpId,
              hash: clientDataHash,
              allowCredentialDescriptorList: [
                { id: parseCredentialId(credentialId), type: "public-key" },
              ],
              requireUserVerification: false,
              extensions: {},
              fallbackSupported: false,
              assumeUserPresence: true,
            },
            windowReference,
          );

          const valid = await crypto.subtle.verify(
            { name: "ECDSA", hash: "SHA-384" },
            keyPair.publicKey,
            derToP1363(assertion.signature, 48),
            new Uint8Array([...assertion.authenticatorData, ...new Uint8Array(clientDataHash)]),
          );
          expect(valid).toBe(true);
        });
      });

      // Spec: use the first supported algorithm in credTypesAndPubKeyAlgs.
      it("should pick the first supported algorithm in the RP's order", async () => {
        const params = await createParams({
          credTypesAndPubKeyAlgs: [
            { alg: UnsupportedAlgorithm, type: "public-key" },
            { alg: Fido2AlgorithmIdentifier.ES384, type: "public-key" },
            { alg: Fido2AlgorithmIdentifier.ES256, type: "public-key" },
          ],
        });

        const result = await authenticator.makeCredential(params, windowReference);

        expect(result.publicKeyAlgorithm).toBe(Fido2AlgorithmIdentifier.ES384);
        expect(savedCipher.login.fido2Credentials[0].keyCurve).toBe("P-384");
      });

      it.each([
        {
          alg: Fido2AlgorithmIdentifier.ES256,
          curve: "P-256",
          hash: "SHA-256",
          coseAlg: [0x26],
          coseCurve: 1,
          length: 32,
        },
        {
          alg: Fido2AlgorithmIdentifier.ES384,
          curve: "P-384",
          hash: "SHA-384",
          coseAlg: [0x38, 0x22],
          coseCurve: 2,
          length: 48,
        },
      ])(
        "should create a $curve credential and sign assertions with it",
        async ({ alg, curve, hash, coseAlg, coseCurve, length }) => {
          const params = await createParams({
            credTypesAndPubKeyAlgs: [{ alg, type: "public-key" }],
          });

          const created = await authenticator.makeCredential(params, windowReference);

          expect(created.publicKeyAlgorithm).toBe(alg);
          expect(savedCipher.login.fido2Credentials[0].keyCurve).toBe(curve);

          // COSE key follows rpIdHash, flags, counter, AAGUID and the 16 byte credential ID.
          const coseKey = created.authData.slice(71);
          const xHeader = [0xa5, 0x01, 0x02, 0x03, ...coseAlg, 0x20, coseCurve, 0x21, 0x58, length];
          const yHeader = [0x22, 0x58, length];
          const yStart = xHeader.length + length;
          expect(coseKey.length).toBe(yStart + yHeader.length + length);
          expect(coseKey.slice(0, xHeader.length)).toEqual(new Uint8Array(xHeader));
          expect(coseKey.slice(yStart, yStart + yHeader.length)).toEqual(new Uint8Array(yHeader));

          const publicKey = await crypto.subtle.importKey(
            "jwk",
            {
              kty: "EC",
              crv: curve,
              x: Fido2Utils.arrayToString(coseKey.slice(xHeader.length, yStart)),
              y: Fido2Utils.arrayToString(coseKey.slice(yStart + yHeader.length)),
            },
            { name: "ECDSA", namedCurve: curve },
            false,
            ["verify"],
          );

          savedCipher.id = cipherId;
          serveCiphers([savedCipher]);
          const clientDataHash = await createClientDataHash();

          const assertion = await authenticator.getAssertion(
            {
              rpId: RpId,
              hash: clientDataHash,
              allowCredentialDescriptorList: [{ id: created.credentialId, type: "public-key" }],
              requireUserVerification: false,
              extensions: {},
              fallbackSupported: false,
              assumeUserPresence: true,
            },
            windowReference,
          );

          const signedData = new Uint8Array([
            ...assertion.authenticatorData,
            ...new Uint8Array(clientDataHash),
          ]);
          const valid = await crypto.subtle.verify(
            { name: "ECDSA", hash },
            publicKey,
            derToP1363(assertion.signature, length),
            signedData,
          );
          expect(valid).toBe(true);
        },
      );

      describe("stored private key format", () => {
        /** Signs `clientDataHash` with a single stored credential that has the given key fields. */
        async function assertWithStoredKey(
          storedKey: Pick<Fido2CredentialView, "keyAlgorithm" | "keyCurve" | "keyValue">,
          clientDataHash: ArrayBuffer,
        ) {
          const credentialId = Utils.newGuid();
          serveCiphers([
            createCipherView({ type: CipherType.Login }, { credentialId, ...storedKey }),
          ]);
          return await authenticator.getAssertion(
            {
              rpId: RpId,
              hash: clientDataHash,
              allowCredentialDescriptorList: [
                { id: parseCredentialId(credentialId), type: "public-key" },
              ],
              requireUserVerification: false,
              extensions: {},
              fallbackSupported: false,
              assumeUserPresence: true,
            },
            windowReference,
          );
        }

        async function verifyAssertion(
          assertion: { authenticatorData: Uint8Array; signature: Uint8Array },
          clientDataHash: ArrayBuffer,
          publicKey: CryptoKey,
          hash: string,
          coordinateLength: number,
        ) {
          return await crypto.subtle.verify(
            { name: "ECDSA", hash },
            publicKey,
            derToP1363(assertion.signature, coordinateLength),
            new Uint8Array([...assertion.authenticatorData, ...new Uint8Array(clientDataHash)]),
          );
        }

        it("should store an ES256 key as PKCS#8 with keyAlgorithm ECDSA", async () => {
          const keyPair = await createKeyPair();
          jest.spyOn(crypto.subtle, "generateKey").mockResolvedValueOnce(keyPair);
          const params = await createParams({
            credTypesAndPubKeyAlgs: [{ alg: Fido2AlgorithmIdentifier.ES256, type: "public-key" }],
          });

          await authenticator.makeCredential(params, windowReference);

          const stored = savedCipher.login.fido2Credentials[0];
          expect(stored.keyAlgorithm).toBe("ECDSA");
          expect(stored.keyCurve).toBe("P-256");
          expect(stored.keyValue).toBe(
            Fido2Utils.arrayToString(
              new Uint8Array(await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)),
            ),
          );
        });

        it("should store an ES384 key as a COSE_Key with keyAlgorithm COSE", async () => {
          const params = await createParams({
            credTypesAndPubKeyAlgs: [{ alg: Fido2AlgorithmIdentifier.ES384, type: "public-key" }],
          });

          const created = await authenticator.makeCredential(params, windowReference);

          const stored = savedCipher.login.fido2Credentials[0];
          expect(stored.keyAlgorithm).toBe("COSE");
          expect(stored.keyCurve).toBe("P-384");
          const privateCoseKey = hex(Fido2Utils.stringToArray(stored.keyValue));
          const privateLayout = privateCoseKey.match(
            /^a601020338222002215830([0-9a-f]{96})225830([0-9a-f]{96})235830[0-9a-f]{96}$/,
          );
          expect(privateLayout).not.toBeNull();
          // The public COSE_Key in authData follows rpIdHash, flags, counter, AAGUID and the
          // 16 byte credential ID.
          const publicCoseKey = hex(created.authData.slice(71));
          const publicLayout = publicCoseKey.match(
            /^a501020338222002215830([0-9a-f]{96})225830([0-9a-f]{96})$/,
          );
          expect(publicLayout).not.toBeNull();
          expect(privateLayout?.slice(1)).toEqual(publicLayout?.slice(1));
        });

        it("should store the COSE_Key of a fixed P-384 key as the expected bytes", async () => {
          jest
            .spyOn(crypto.subtle, "generateKey")
            .mockResolvedValueOnce(await importP384TestVectorKeyPair());
          const params = await createParams({
            credTypesAndPubKeyAlgs: [{ alg: Fido2AlgorithmIdentifier.ES384, type: "public-key" }],
          });

          await authenticator.makeCredential(params, windowReference);

          const stored = savedCipher.login.fido2Credentials[0];
          expect(hex(Fido2Utils.stringToArray(stored.keyValue))).toBe(P384TestVector.coseKey);
        });

        it("should sign with a stored COSE_Key", async () => {
          const keyPair = await importP384TestVectorKeyPair();
          const clientDataHash = await createClientDataHash();

          const assertion = await assertWithStoredKey(
            {
              keyAlgorithm: "COSE",
              keyCurve: "P-384",
              keyValue: hexToBase64Url(P384TestVector.coseKey),
            },
            clientDataHash,
          );

          expect(
            await verifyAssertion(assertion, clientDataHash, keyPair.publicKey, "SHA-384", 48),
          ).toBe(true);
        });

        it("should sign with a P-384 key stored as PKCS#8 with keyAlgorithm ECDSA", async () => {
          const keyPair = await importP384TestVectorKeyPair();
          const clientDataHash = await createClientDataHash();

          const assertion = await assertWithStoredKey(
            {
              keyAlgorithm: "ECDSA",
              keyCurve: "P-384",
              keyValue: Fido2Utils.arrayToString(
                new Uint8Array(await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)),
              ),
            },
            clientDataHash,
          );

          expect(
            await verifyAssertion(assertion, clientDataHash, keyPair.publicKey, "SHA-384", 48),
          ).toBe(true);
        });

        const { x, y, d } = P384TestVector.coseComponents;
        const validEntries = {
          kty: "0102",
          alg: "033822",
          crv: "2002",
          x: `215830${x}`,
          y: `225830${y}`,
          d: `235830${d}`,
        };
        /** Hex of a CBOR map with the valid P-384 entries, with some entries replaced or removed. */
        function coseKeyWith(changes: Partial<Record<keyof typeof validEntries, string | null>>) {
          const entries = Object.entries({ ...validEntries, ...changes })
            .map(([, entry]) => entry)
            .filter((entry): entry is string => entry !== null);
          return (0xa0 + entries.length).toString(16) + entries.join("");
        }

        it.each([
          ["an unknown keyAlgorithm", "EdDSA", "P-384", P384TestVector.coseKey],
          ["a COSE_Key labeled as PKCS#8", "ECDSA", "P-384", P384TestVector.coseKey],
          ["a keyCurve that does not match the COSE alg", "COSE", "P-256", P384TestVector.coseKey],
          ["key type OKP", "COSE", "P-384", coseKeyWith({ kty: "0101" })],
          ["a missing key type", "COSE", "P-384", coseKeyWith({ kty: null })],
          ["unsupported alg RS256", "COSE", "P-384", coseKeyWith({ alg: "03390100" })],
          ["a missing alg", "COSE", "P-384", coseKeyWith({ alg: null })],
          ["a text alg", "COSE", "P-384", coseKeyWith({ alg: "03654553333834" })],
          ["curve P-256 with alg ES384", "COSE", "P-384", coseKeyWith({ crv: "2001" })],
          ["a missing curve", "COSE", "P-384", coseKeyWith({ crv: null })],
          ["a missing d", "COSE", "P-384", coseKeyWith({ d: null })],
          ["a missing x", "COSE", "P-384", coseKeyWith({ x: null })],
          ["a missing y", "COSE", "P-384", coseKeyWith({ y: null })],
          ["a 47 byte d", "COSE", "P-384", coseKeyWith({ d: `23582f${d.slice(2)}` })],
          ["a 49 byte x", "COSE", "P-384", coseKeyWith({ x: `21583100${x}` })],
          ["a 47 byte y", "COSE", "P-384", coseKeyWith({ y: `22582f${y.slice(2)}` })],
          ["an integer d", "COSE", "P-384", coseKeyWith({ d: "2301" })],
          ["a text label for d", "COSE", "P-384", coseKeyWith({ d: `6164${"5830"}${d}` })],
          ["a CBOR array", "COSE", "P-384", "820102"],
          ["a CBOR integer", "COSE", "P-384", "02"],
          ["truncated bytes", "COSE", "P-384", P384TestVector.coseKey.slice(0, -2)],
          ["trailing bytes", "COSE", "P-384", `${P384TestVector.coseKey}00`],
          ["garbage bytes", "COSE", "P-384", "ffffffff"],
          ["empty bytes", "COSE", "P-384", ""],
        ])(
          "should fail with an unknown error for %s",
          async (_, keyAlgorithm, keyCurve, coseKeyHex) => {
            const result = assertWithStoredKey(
              {
                keyAlgorithm: keyAlgorithm as Fido2CredentialView["keyAlgorithm"],
                keyCurve: keyCurve as Fido2CredentialView["keyCurve"],
                keyValue: hexToBase64Url(coseKeyHex),
              },
              await createClientDataHash(),
            );

            await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.Unknown);
          },
        );
      });
    });

    async function createParams(
      params: Partial<Fido2AuthenticatorMakeCredentialsParams> = {},
    ): Promise<Fido2AuthenticatorMakeCredentialsParams> {
      return {
        hash: params.hash ?? (await createClientDataHash()),
        rpEntity: params.rpEntity ?? {
          name: "Bitwarden",
          id: RpId,
        },
        userEntity: params.userEntity ?? {
          id: randomBytes(64),
          name: "jane.doe@bitwarden.com",
          displayName: "Jane Doe",
          icon: " data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAAOhJREFUeNpiFI+9E8DAwDAfiAUYSAMfgDiQBVmzlSYnUTqPXf/OANWzngVZ87pKKaIMCGp/BjeEhRjFMKAjx8bQFC2CIs9CpHNxAiYGCsEQM4Cfiwm3AY9f/yZogIcRN4ZahAFv/jAcu4E7xMNtecEYpAakFqsX8me9Yvj07R+G5jR3foaJqWJgOZAaZMAIzAv/kQV05NgZ5hdIMMiKQJIIyEYrDU6wrYkTXjBcefQTvwGwwCoJFGJIBdoMArN3fmToWf+O4SMW14EMeI8rJ8Jcgexn9BwJCoNEaNbEACCN+DSDsjNAgAEAri9Zii/uDMsAAAAASUVORK5CYII=",
        },
        credTypesAndPubKeyAlgs: params.credTypesAndPubKeyAlgs ?? [
          {
            alg: -7, // ES256
            type: "public-key",
          },
        ],
        excludeCredentialDescriptorList: params.excludeCredentialDescriptorList ?? [
          {
            id: randomBytes(16),
            transports: ["internal"],
            type: "public-key",
          },
        ],
        requireResidentKey: params.requireResidentKey ?? false,
        requireUserVerification: params.requireUserVerification ?? false,
        fallbackSupported: params.fallbackSupported ?? false,
        extensions: params.extensions ?? {
          appid: undefined,
          appidExclude: undefined,
          credProps: undefined,
          uvm: false as boolean,
        },
      };
    }

    type InvalidParams = Awaited<ReturnType<typeof createInvalidParams>>;
    async function createInvalidParams() {
      return {
        unsupportedAlgorithm: await createParams({
          credTypesAndPubKeyAlgs: [{ alg: 9001, type: "public-key" }],
        }),
        invalidRk: await createParams({ requireResidentKey: "invalid-value" as any }),
        invalidUv: await createParams({
          requireUserVerification: "invalid-value" as any,
        }),
      };
    }
  });

  describe("getAssertion", () => {
    let invalidParams!: InvalidParams;

    beforeEach(async () => {
      invalidParams = await createInvalidParams();
    });

    describe("invalid input parameters", () => {
      it("should throw error when requireUserVerification has invalid value", async () => {
        const result = async () =>
          await authenticator.getAssertion(invalidParams.invalidUv, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.Unknown);
      });

      /**
       * Spec: If requireUserVerification is true and the authenticator cannot perform user verification, return an error code equivalent to "ConstraintError" and terminate the operation.
       * Deviation: User verification is checked before checking for excluded credentials
       **/
      /** NOTE: This test should only be activated if we disable support for user verification */
      it.skip("should throw error if requireUserVerification is set to true", async () => {
        const params = await createParams({ requireUserVerification: true });

        const result = async () => await authenticator.getAssertion(params, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.Constraint);
      });
    });

    describe("vault is missing non-discoverable credential", () => {
      let credentialId: string;
      let params: Fido2AuthenticatorGetAssertionParams;

      beforeEach(async () => {
        credentialId = Utils.newGuid();
        params = await createParams({
          allowCredentialDescriptorList: [
            { id: parseCredentialId(credentialId), type: "public-key" },
          ],
          rpId: RpId,
        });
      });

      /**
       * Spec: If credentialOptions is now empty, return an error code equivalent to "NotAllowedError" and terminate the operation.
       * Deviation: We do not throw error but instead inform the user and allow the user to fallback to browser implementation.
       **/
      it("should inform user if no credential exists when fallback is not supported", async () => {
        params.fallbackSupported = false;
        serveCiphers([]);
        userInterfaceSession.informCredentialNotFound.mockResolvedValue();

        try {
          await authenticator.getAssertion(params, windowReference);
          // eslint-disable-next-line no-empty
        } catch {}

        expect(userInterfaceSession.informCredentialNotFound).toHaveBeenCalled();
      });

      it("should inform user if credential exists but rpId does not match", async () => {
        const cipher = await createCipherView({ type: CipherType.Login });
        cipher.login.fido2Credentials[0].credentialId = credentialId;
        cipher.login.fido2Credentials[0].rpId = "mismatch-rpid";
        serveCiphers([cipher]);
        userInterfaceSession.informCredentialNotFound.mockResolvedValue();

        try {
          await authenticator.getAssertion(params, windowReference);
          // eslint-disable-next-line no-empty
        } catch {}

        expect(userInterfaceSession.informCredentialNotFound).toHaveBeenCalled();
      });
    });

    describe("vault is missing discoverable credential", () => {
      let params: Fido2AuthenticatorGetAssertionParams;

      beforeEach(async () => {
        params = await createParams({
          allowCredentialDescriptorList: [],
          rpId: RpId,
        });
        serveCiphers([]);
      });

      /** Spec: If credentialOptions is now empty, return an error code equivalent to "NotAllowedError" and terminate the operation. */
      it("should throw error", async () => {
        const result = async () => await authenticator.getAssertion(params, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.NotAllowed);
      });
    });

    describe("vault contains credential", () => {
      let credentialIds: string[];
      let ciphers: CipherView[];
      let params: Fido2AuthenticatorGetAssertionParams;

      beforeEach(async () => {
        credentialIds = [Utils.newGuid(), "b64.Lb5SVTumSV6gYJpeWh3laA"];
        ciphers = [
          await createCipherView(
            { type: CipherType.Login },
            { credentialId: credentialIds[0], rpId: RpId, discoverable: false },
          ),
          await createCipherView(
            { type: CipherType.Login },
            { credentialId: credentialIds[1], rpId: RpId, discoverable: true },
          ),
        ];
        params = await createParams({
          allowCredentialDescriptorList: credentialIds.map((credentialId) => ({
            id: parseCredentialId(credentialId),
            type: "public-key",
          })),
          rpId: RpId,
        });
        serveCiphers(ciphers);
      });

      it("should ask for all credentials in list when `params` contains allowedCredentials list", async () => {
        userInterfaceSession.pickCredential.mockResolvedValue({
          cipherId: ciphers[0].id,
          userVerified: false,
        });

        await authenticator.getAssertion(params, windowReference);

        expect(userInterfaceSession.pickCredential).toHaveBeenCalledWith({
          cipherIds: ciphers.map((c) => c.id),
          userVerification: false,
          masterPasswordRepromptRequired: false,
        });
      });

      it("should only ask for discoverable credentials matched by rpId when params does not contains allowedCredentials list", async () => {
        params.allowCredentialDescriptorList = undefined;
        const discoverableCiphers = ciphers.filter((c) => c.login.fido2Credentials[0].discoverable);
        userInterfaceSession.pickCredential.mockResolvedValue({
          cipherId: discoverableCiphers[0].id,
          userVerified: false,
        });

        await authenticator.getAssertion(params, windowReference);

        expect(userInterfaceSession.pickCredential).toHaveBeenCalledWith({
          cipherIds: [discoverableCiphers[0].id],
          userVerification: false,
          masterPasswordRepromptRequired: false,
        });
      });

      for (const userVerification of [true, false]) {
        /** Spec: Prompt the user to select a public key credential source selectedCredential from credentialOptions. */
        it(`should request confirmation from user when user verification is ${userVerification}`, async () => {
          params.requireUserVerification = userVerification;
          userInterfaceSession.pickCredential.mockResolvedValue({
            cipherId: ciphers[0].id,
            userVerified: userVerification,
          });

          await authenticator.getAssertion(params, windowReference);

          expect(userInterfaceSession.pickCredential).toHaveBeenCalledWith({
            cipherIds: ciphers.map((c) => c.id),
            userVerification,
            masterPasswordRepromptRequired: false,
          });
        });
      }

      /** Spec: If the user does not consent, return an error code equivalent to "NotAllowedError" and terminate the operation. */
      it("should throw error", async () => {
        userInterfaceSession.pickCredential.mockResolvedValue({
          cipherId: undefined,
          userVerified: false,
        });

        const result = async () => await authenticator.getAssertion(params, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.NotAllowed);
      });

      it("should throw error if user verification fails and cipher requires reprompt", async () => {
        ciphers[0].reprompt = CipherRepromptType.Password;
        userInterfaceSession.pickCredential.mockResolvedValue({
          cipherId: ciphers[0].id,
          userVerified: false,
        });

        const result = async () => await authenticator.getAssertion(params, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.NotAllowed);
      });
    });

    describe("assertion of credential", () => {
      let keyPair: CryptoKeyPair;
      let credentialIds: string[];
      let selectedCredentialId: string;
      let ciphers: CipherView[];
      let fido2Credentials: Fido2CredentialView[];
      let params: Fido2AuthenticatorGetAssertionParams;

      const init = async () => {
        keyPair = await createKeyPair();
        credentialIds = [Utils.newGuid(), Utils.newGuid()];
        const keyValue = Fido2Utils.arrayToString(
          new Uint8Array(await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)),
        );
        ciphers = credentialIds.map((id) =>
          createCipherView(
            { type: CipherType.Login },
            { credentialId: id, rpId: RpId, counter: 9000, keyValue },
          ),
        );
        fido2Credentials = ciphers.map((c) => c.login.fido2Credentials[0]);
        selectedCredentialId = credentialIds[0];
        params = await createParams({
          allowCredentialDescriptorList: credentialIds.map((credentialId) => ({
            id: parseCredentialId(credentialId),
            type: "public-key",
          })),
          rpId: RpId,
        });
        serveCiphers(ciphers);
        userInterfaceSession.pickCredential.mockResolvedValue({
          cipherId: ciphers[0].id,
          userVerified: false,
        });
      };
      beforeEach(init);

      /** Spec: Increment the credential associated signature counter */
      it("should increment counter and save to server when stored counter is larger than zero", async () => {
        ciphers[0].login.fido2Credentials[0].counter = 9000;

        await authenticator.getAssertion(params, windowReference);

        expect(cipherService.updateWithServer).toHaveBeenCalledWith(
          expect.objectContaining({
            id: ciphers[0].id,
            login: expect.objectContaining({
              fido2Credentials: [
                expect.objectContaining({
                  counter: 9001,
                }),
              ],
            }),
          }),
          "testId",
          undefined,
        );
      });

      /** Spec: Authenticators that do not implement a signature counter leave the signCount in the authenticator data constant at zero. */
      it("should not save to server when stored counter is zero", async () => {
        ciphers[0].login.fido2Credentials[0].counter = 0;

        await authenticator.getAssertion(params, windowReference);

        expect(cipherService.updateWithServer).not.toHaveBeenCalled();
      });

      it("should return an assertion result", async () => {
        const result = await authenticator.getAssertion(params, windowReference);

        const encAuthData = result.authenticatorData;
        const rpIdHash = encAuthData.slice(0, 32);
        const flags = encAuthData.slice(32, 33);
        const counter = encAuthData.slice(33, 37);

        expect(result.selectedCredential.id).toEqual(parseCredentialId(selectedCredentialId));
        expect(result.selectedCredential.userHandle).toEqual(
          Fido2Utils.stringToArray(fido2Credentials[0].userHandle),
        );
        expect(rpIdHash).toEqual(
          new Uint8Array([
            0x22, 0x6b, 0xb3, 0x92, 0x02, 0xff, 0xf9, 0x22, 0xdc, 0x74, 0x05, 0xcd, 0x28, 0xa8,
            0x34, 0x5a, 0xc4, 0xf2, 0x64, 0x51, 0xd7, 0x3d, 0x0b, 0x40, 0xef, 0xf3, 0x1d, 0xc1,
            0xd0, 0x5c, 0x3d, 0xc3,
          ]),
        );
        expect(flags).toEqual(new Uint8Array([0b00011001])); // UP = true, BE = true, BS = true
        expect(counter).toEqual(new Uint8Array([0, 0, 0x23, 0x29])); // 9001 in hex

        // Verify signature
        // TODO: Cannot verify signature because it has been converted into DER format
        // const sigBase = new Uint8Array([
        //   ...result.authenticatorData,
        //   ...Fido2Utils.bufferSourceToUint8Array(params.hash),
        // ]);
        // const isValidSignature = await crypto.subtle.verify(
        //   { name: "ECDSA", hash: { name: "SHA-256" } },
        //   keyPair.publicKey,
        //   result.signature,
        //   sigBase
        // );
        // expect(isValidSignature).toBe(true);
      });

      it("should always generate unique signatures even if the input is the same", async () => {
        const signatures = new Set();

        for (let i = 0; i < 10; ++i) {
          await init(); // Reset inputs
          const result = await authenticator.getAssertion(params, windowReference);

          const counter = result.authenticatorData.slice(33, 37);
          expect(counter).toEqual(new Uint8Array([0, 0, 0x23, 0x29])); // double check that the counter doesn't change

          const signature = Fido2Utils.arrayToString(result.signature);
          if (signatures.has(signature)) {
            throw new Error("Found duplicate signature");
          }
          signatures.add(signature);
        }
      });

      /** Spec: If any error occurred while generating the assertion signature, return an error code equivalent to "UnknownError" and terminate the operation. */
      it("should throw unknown error if creation fails", async () => {
        cipherService.updateWithServer.mockRejectedValue(new Error("Internal error"));

        const result = async () => await authenticator.getAssertion(params, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.Unknown);
      });
    });

    describe("leased passkeys", () => {
      let leased: CipherView;
      let params: Fido2AuthenticatorGetAssertionParams;

      beforeEach(async () => {
        leased = createCipherView();
        params = await createParams();
        // The stored copy of a leased item is restricted, so the stored lookups drop it.
        serveCiphers([]);
        serveLeased([leased]);
        userInterfaceSession.pickCredential.mockResolvedValue({
          cipherId: leased.id,
          userVerified: false,
        });
      });

      it("offers a passkey from a leased item", async () => {
        const result = await authenticator.getAssertion(params, windowReference);

        expect(userInterfaceSession.pickCredential).toHaveBeenCalledWith(
          expect.objectContaining({ cipherIds: [leased.id] }),
        );
        expect(result.selectedCredential.id).toEqual(
          parseCredentialId(leased.login.fido2Credentials[0].credentialId),
        );
        expect(cipherService.updateWithServer).not.toHaveBeenCalled();
      });

      it("finds a leased passkey for silent discovery", async () => {
        const result = await authenticator.silentCredentialDiscovery(RpId);

        expect(result.map((credential) => credential.credentialId)).toEqual([
          leased.login.fido2Credentials[0].credentialId,
        ]);
      });

      it("offers the stored copy when a stored copy and a leased copy share an ID", async () => {
        const stored = createCipherView(
          { type: CipherType.Login, id: leased.id },
          { credentialId: leased.login.fido2Credentials[0].credentialId, rpId: RpId },
        );
        serveCiphers([stored]);

        await authenticator.getAssertion(params, windowReference);

        expect(userInterfaceSession.pickCredential).toHaveBeenCalledWith(
          expect.objectContaining({ cipherIds: [leased.id] }),
        );
        expect(revealedCipherService.get).not.toHaveBeenCalled();
      });

      it("refuses the sign-in when the lease ends before the user picks", async () => {
        revealedCipherService.get.mockReturnValue(undefined);

        const result = async () => await authenticator.getAssertion(params, windowReference);

        await expect(result).rejects.toThrow(Fido2AuthenticatorErrorCode.NotAllowed);
        expect(cipherService.updateWithServer).not.toHaveBeenCalled();
      });

      it("saves a counter with the unchanged leased view as the original, then refreshes it", async () => {
        leased.login.fido2Credentials[0].counter = 9000;

        await authenticator.getAssertion(params, windowReference);

        expect(cipherService.updateWithServer).toHaveBeenCalledWith(
          expect.objectContaining({
            id: leased.id,
            login: expect.objectContaining({
              fido2Credentials: [expect.objectContaining({ counter: 9001 })],
            }),
          }),
          "testId",
          leased,
        );
        expect(leased.login.fido2Credentials[0].counter).toBe(9000);
        expect(leased.login.fido2Credentials[0].keyValue).toBeDefined();
        expect(revealedCipherService.refresh).toHaveBeenCalledWith("testId", leased.id);
      });

      it("keeps every passkey field except the counter in the saved copy", async () => {
        const credential = leased.login.fido2Credentials[0];
        credential.counter = 41;
        credential.userName = "admin@example.com";
        credential.userDisplayName = "Admin";
        credential.rpName = "Example";
        credential.creationDate = new Date("2026-11-01T10:00:00.000Z");
        const before = credential.toSdkFido2CredentialFullView();

        await authenticator.getAssertion(params, windowReference);

        const saved: CipherView = cipherService.updateWithServer.mock.calls[0][0];
        expect(saved.login.fido2Credentials).toHaveLength(1);
        expect(saved.login.fido2Credentials[0].toSdkFido2CredentialFullView()).toEqual({
          ...before,
          counter: "42",
        });
      });
    });

    describe("silentCredentialDiscovery", () => {
      it("returns the fido2Credentials of a cipher found by its rpId", async () => {
        const credentialId = Utils.newGuid();
        const cipher = await createCipherView(
          { type: CipherType.Login },
          { credentialId, rpId: RpId, discoverable: true },
        );
        const ciphers = [cipher];
        serveCiphers(ciphers);

        const result = await authenticator.silentCredentialDiscovery(RpId);

        expect(result).toEqual([cipher.login.fido2Credentials[0]]);
      });
    });

    async function createParams(
      params: Partial<Fido2AuthenticatorGetAssertionParams> = {},
    ): Promise<Fido2AuthenticatorGetAssertionParams> {
      return {
        rpId: params.rpId ?? RpId,
        hash: params.hash ?? (await createClientDataHash()),
        allowCredentialDescriptorList: params.allowCredentialDescriptorList ?? [],
        requireUserVerification: params.requireUserVerification ?? false,
        extensions: params.extensions ?? {},
        fallbackSupported: params.fallbackSupported ?? false,
      };
    }

    type InvalidParams = Awaited<ReturnType<typeof createInvalidParams>>;
    async function createInvalidParams() {
      const emptyRpId = await createParams();
      emptyRpId.rpId = undefined as any;
      return {
        emptyRpId,
        invalidUv: await createParams({
          requireUserVerification: "invalid-value" as any,
        }),
      };
    }
  });
});

function createCipherView(
  data: Partial<Omit<CipherView, "fido2Credential">> = {},
  fido2Credential: Partial<Fido2CredentialView> = {},
): CipherView {
  const cipher = new CipherView();
  cipher.id = data.id ?? Utils.newGuid();
  cipher.type = CipherType.Login;
  cipher.localData = {};

  const fido2CredentialView = new Fido2CredentialView();
  fido2CredentialView.credentialId = fido2Credential.credentialId ?? Utils.newGuid();
  fido2CredentialView.rpId = fido2Credential.rpId ?? RpId;
  fido2CredentialView.counter = fido2Credential.counter ?? 0;
  fido2CredentialView.userHandle =
    fido2Credential.userHandle ?? Fido2Utils.arrayToString(randomBytes(16));
  fido2CredentialView.userName = fido2Credential.userName;
  fido2CredentialView.keyAlgorithm = fido2Credential.keyAlgorithm ?? "ECDSA";
  fido2CredentialView.keyCurve = fido2Credential.keyCurve ?? "P-256";
  fido2CredentialView.discoverable = fido2Credential.discoverable ?? true;
  fido2CredentialView.keyValue =
    fido2Credential.keyValue ??
    "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgTC-7XDZipXbaVBlnkjlBgO16ZmqBZWejK2iYo6lV0dehRANCAASOcM2WduNq1DriRYN7ZekvZz-bRhA-qNT4v0fbp5suUFJyWmgOQ0bybZcLXHaerK5Ep1JiSrQcewtQNgLtry7f";

  cipher.login = new LoginView();
  cipher.login.fido2Credentials = [fido2CredentialView];

  return cipher;
}

async function createClientDataHash() {
  const encoder = new TextEncoder();
  const clientData = encoder.encode(
    JSON.stringify({
      type: "webauthn.create",
      challenge: Fido2Utils.arrayToString(randomBytes(16)),
      origin: RpId,
      crossOrigin: false,
    }),
  );
  return await crypto.subtle.digest({ name: "SHA-256" }, clientData);
}

/** This is a fake function that always returns the same byte sequence */
function randomBytes(length: number) {
  return new Uint8Array(Array.from({ length }, (_, k) => k % 255));
}

async function createKeyPair() {
  return await crypto.subtle.generateKey(
    {
      name: "ECDSA",
      namedCurve: "P-256",
    },
    true,
    ["sign", "verify"],
  );
}

/** Converts a DER ECDSA signature to IEEE P1363 (r || s), as WebCrypto expects. */
function derToP1363(der: Uint8Array, length: number): Uint8Array<ArrayBuffer> {
  // Skip the SEQUENCE tag and length byte.
  let offset = 2;
  const result = new Uint8Array(length * 2);

  for (const half of [0, 1]) {
    const intLength = der[offset + 1];
    const int = der.slice(offset + 2, offset + 2 + intLength);
    const unpadded = int[0] === 0 ? int.slice(1) : int;
    result.set(unpadded, half * length + length - unpadded.length);
    offset += 2 + intLength;
  }

  return result;
}

async function importP384TestVectorKeyPair(): Promise<CryptoKeyPair> {
  const { d, ...publicJwk } = P384TestVector.jwk;
  const algorithm = { name: "ECDSA", namedCurve: "P-384" };
  return {
    privateKey: await crypto.subtle.importKey("jwk", { ...publicJwk, d }, algorithm, true, [
      "sign",
    ]),
    publicKey: await crypto.subtle.importKey("jwk", publicJwk, algorithm, true, ["verify"]),
  };
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBase64Url(hexString: string): string {
  return Fido2Utils.arrayToString(new Uint8Array(Buffer.from(hexString, "hex")));
}
