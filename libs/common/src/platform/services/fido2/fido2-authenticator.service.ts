// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { filter, firstValueFrom, map, timeout } from "rxjs";

import { SdkRandomNumberClient } from "@bitwarden/sdk-internal";

import { AccountService } from "../../../auth/abstractions/account.service";
import { getUserId } from "../../../auth/services/account.service";
import { FeatureFlag } from "../../../enums/feature-flag.enum";
import { CipherId, UserId } from "../../../types/guid";
import { CipherService } from "../../../vault/abstractions/cipher.service";
import { RevealedCipherService } from "../../../vault/abstractions/revealed-cipher.service";
import { SyncService } from "../../../vault/abstractions/sync/sync.service.abstraction";
import { CipherRepromptType } from "../../../vault/enums/cipher-reprompt-type";
import { CipherType } from "../../../vault/enums/cipher-type";
import { Cipher } from "../../../vault/models/domain/cipher";
import { CipherView } from "../../../vault/models/view/cipher.view";
import { Fido2CredentialView } from "../../../vault/models/view/fido2-credential.view";
import { CipherViewLike, CipherViewLikeUtils } from "../../../vault/utils/cipher-view-like-utils";
import { filterOutNullish } from "../../../vault/utils/observable-utilities";
import { ConfigService } from "../../abstractions/config/config.service";
import {
  Fido2AlgorithmIdentifier,
  Fido2AuthenticatorError,
  Fido2AuthenticatorErrorCode,
  Fido2AuthenticatorGetAssertionParams,
  Fido2AuthenticatorGetAssertionResult,
  Fido2AuthenticatorMakeCredentialResult,
  Fido2AuthenticatorMakeCredentialsParams,
  Fido2AuthenticatorService as Fido2AuthenticatorServiceAbstraction,
  PublicKeyCredentialDescriptor,
} from "../../abstractions/fido2/fido2-authenticator.service.abstraction";
import { Fido2UserInterfaceService } from "../../abstractions/fido2/fido2-user-interface.service.abstraction";
import { LogService } from "../../abstractions/log.service";
import { SdkLoadService } from "../../abstractions/sdk/sdk-load.service";
import { Utils } from "../../misc/utils";

import { CBOR } from "./cbor";
import { compareCredentialIds, parseCredentialId } from "./credential-id-utils";
import { p1363ToDer } from "./ecdsa-utils";
import { algorithmByCurve, algorithmById, EcdsaAlgorithm } from "./fido2-algorithms";
import { Fido2Utils } from "./fido2-utils";
import { guidToStandardFormat } from "./guid-utils";

// AAGUID: d548826e-79b4-db40-a3d8-11116f7e8349
export const AAGUID = new Uint8Array([
  0xd5, 0x48, 0x82, 0x6e, 0x79, 0xb4, 0xdb, 0x40, 0xa3, 0xd8, 0x11, 0x11, 0x6f, 0x7e, 0x83, 0x49,
]);

const KeyUsages: KeyUsage[] = ["sign"];

// CBOR encoding constants. https://www.rfc-editor.org/rfc/rfc8949#section-3
const CborNegativeIntMajorType = 0x20;
const CborOneByteArgument = 24;
const CborDirectArgumentLimit = 24;
const CborMapOf5 = 0xa5;
const CborMapOf6 = 0xa6;
const CborByteStringOneByteLength = 0x58;
// COSE key type EC2. https://www.rfc-editor.org/rfc/rfc9053#section-7.1
const CoseKeyTypeEc2 = 0x02;

/**
 * Bitwarden implementation of the WebAuthn Authenticator Model as described by W3C
 * https://www.w3.org/TR/webauthn-3/#sctn-authenticator-model
 *
 * It is highly recommended that the W3C specification is used a reference when reading this code.
 */
export class Fido2AuthenticatorService<
  ParentWindowReference,
> implements Fido2AuthenticatorServiceAbstraction<ParentWindowReference> {
  /** The leased views that {@link passkeyCiphers} returned, so a sign-in knows its cipher is leased. */
  private readonly leasedViews = new WeakSet<CipherView>();

  constructor(
    private cipherService: CipherService,
    private userInterface: Fido2UserInterfaceService<ParentWindowReference>,
    private syncService: SyncService,
    private accountService: AccountService,
    private revealedCipherService: RevealedCipherService,
    private configService: ConfigService,
    private logService?: LogService,
  ) {}

  async makeCredential(
    params: Fido2AuthenticatorMakeCredentialsParams,
    window: ParentWindowReference,
    abortController?: AbortController,
  ): Promise<Fido2AuthenticatorMakeCredentialResult> {
    const userInterfaceSession = await this.userInterface.newSession(
      params.fallbackSupported,
      window,
      abortController,
    );

    try {
      // ES384 creation is behind a feature flag. Signing with existing P-384 keys is not.
      const p384Passkeys = await this.configService.getFeatureFlag(FeatureFlag.P384Passkeys);
      const offered = params.credTypesAndPubKeyAlgs
        .map((p) => p.alg)
        .filter((alg) => p384Passkeys || alg !== Fido2AlgorithmIdentifier.ES384);

      // Spec: use the first supported algorithm, in the RP's order of preference.
      const algorithm = offered.map((alg) => algorithmById(alg)).find((a) => a !== undefined);
      if (algorithm === undefined) {
        const requestedAlgorithms = params.credTypesAndPubKeyAlgs.map((p) => p.alg).join(", ");
        this.logService?.warning(
          `[Fido2Authenticator] No compatible algorithms found, RP requested: ${requestedAlgorithms}`,
        );
        throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.NotSupported);
      }

      if (
        params.requireResidentKey != undefined &&
        typeof params.requireResidentKey !== "boolean"
      ) {
        this.logService?.error(
          `[Fido2Authenticator] Invalid 'requireResidentKey' value: ${String(
            params.requireResidentKey,
          )}`,
        );
        throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.Unknown);
      }

      if (
        params.requireUserVerification != undefined &&
        typeof params.requireUserVerification !== "boolean"
      ) {
        this.logService?.error(
          `[Fido2Authenticator] Invalid 'requireUserVerification' value: ${String(
            params.requireUserVerification,
          )}`,
        );
        throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.Unknown);
      }

      await userInterfaceSession.ensureUnlockedVault();

      // Avoid syncing if we did it reasonably soon as the only reason for syncing is to validate excludeCredentials
      const lastSync = await firstValueFrom(this.syncService.activeUserLastSync$());
      const threshold = new Date().getTime() - 1000 * 60 * 30; // 30 minutes ago

      if (!lastSync || lastSync.getTime() < threshold) {
        await this.syncService.fullSync(false);
      }

      const existingCipherIds = await this.findExcludedCredentials(
        params.excludeCredentialDescriptorList,
      );
      if (existingCipherIds.length > 0) {
        this.logService?.info(
          `[Fido2Authenticator] Aborting due to excluded credential found in vault.`,
        );
        await userInterfaceSession.informExcludedCredential(existingCipherIds);
        throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.NotAllowed);
      }

      let cipher: CipherView;
      let fido2Credential: Fido2CredentialView;
      let keyPair: CryptoKeyPair;
      let userVerified = false;
      let credentialId: string;
      let pubKeyDer: Uint8Array<ArrayBuffer>;
      const response = await userInterfaceSession.confirmNewCredential({
        credentialName: params.rpEntity.name,
        userName: params.userEntity.name,
        userHandle: Fido2Utils.arrayToString(params.userEntity.id),
        userVerification: params.requireUserVerification,
        rpId: params.rpEntity.id,
      });
      const cipherId = response.cipherId;
      userVerified = response.userVerified;

      if (cipherId === undefined) {
        this.logService?.warning(
          `[Fido2Authenticator] Aborting because user confirmation was not received.`,
        );
        throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.NotAllowed);
      }

      try {
        keyPair = await createKeyPair(algorithm);
        pubKeyDer = new Uint8Array(await crypto.subtle.exportKey("spki", keyPair.publicKey));
        const activeUserId = await firstValueFrom(
          this.accountService.activeAccount$.pipe(getUserId),
        );

        const encrypted = await firstValueFrom(
          this.cipherService.ciphers$(activeUserId).pipe(
            map((ciphers) => ciphers[cipherId as CipherId]),
            filter((c) => c !== undefined),
            timeout({
              first: 5000,
              with: () => {
                this.logService?.error(
                  `[Fido2Authenticator] Aborting because cipher with ID ${cipherId} could not be found within timeout.`,
                );
                throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.Unknown);
              },
            }),
            map((c) => new Cipher(c, null)),
          ),
        );

        cipher = await this.cipherService.decrypt(encrypted, activeUserId);

        if (
          !userVerified &&
          (params.requireUserVerification || cipher.reprompt !== CipherRepromptType.None)
        ) {
          this.logService?.warning(
            `[Fido2Authenticator] Aborting because user verification was unsuccessful.`,
          );
          throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.NotAllowed);
        }

        fido2Credential = await createKeyView(params, algorithm, keyPair.privateKey);
        cipher.login.fido2Credentials = [fido2Credential];
        // update username if username is missing
        if (Utils.isNullOrEmpty(cipher.login.username)) {
          cipher.login.username = fido2Credential.userName;
        }
        await this.cipherService.updateWithServer(cipher, activeUserId);
        credentialId = fido2Credential.credentialId;
      } catch (error) {
        this.logService?.error(
          `[Fido2Authenticator] Aborting because of unknown error when creating credential: ${error}`,
        );
        throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.Unknown);
      }

      const authData = await generateAuthData({
        rpId: params.rpEntity.id,
        credentialId: parseCredentialId(credentialId),
        counter: fido2Credential.counter,
        userPresence: true,
        userVerification: userVerified,
        keyPair,
        algorithm,
      });
      const attestationObject = new Uint8Array(
        CBOR.encode({
          fmt: "none",
          attStmt: {},
          authData,
        }),
      );

      return {
        credentialId: parseCredentialId(credentialId),
        attestationObject,
        authData,
        publicKey: pubKeyDer,
        publicKeyAlgorithm: algorithm.id,
      };
    } finally {
      userInterfaceSession.close();
    }
  }

  async getAssertion(
    params: Fido2AuthenticatorGetAssertionParams,
    window: ParentWindowReference,
    abortController?: AbortController,
  ): Promise<Fido2AuthenticatorGetAssertionResult> {
    const userInterfaceSession = await this.userInterface.newSession(
      params.fallbackSupported,
      window,
      abortController,
    );
    try {
      if (
        params.requireUserVerification != undefined &&
        typeof params.requireUserVerification !== "boolean"
      ) {
        this.logService?.error(
          `[Fido2Authenticator] Invalid 'requireUserVerification' value: ${String(
            params.requireUserVerification,
          )}`,
        );
        throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.Unknown);
      }

      let cipherOptions: CipherView[];

      await userInterfaceSession.ensureUnlockedVault();

      // Try to find the passkey locally before causing a sync to speed things up
      // only skip syncing if we found credentials AND all of them have a counter = 0
      cipherOptions = await this.findCredential(params, cipherOptions);
      if (
        cipherOptions.length === 0 ||
        cipherOptions.some((c) => c.login.fido2Credentials.some((p) => p.counter > 0))
      ) {
        // If no passkey is found, or any had a non-zero counter, sync to get the latest data
        await this.syncService.fullSync(false);
        cipherOptions = await this.findCredential(params, cipherOptions);
      }

      if (cipherOptions.length === 0) {
        this.logService?.info(
          `[Fido2Authenticator] Aborting because no matching credentials were found in the vault.`,
        );

        await userInterfaceSession.informCredentialNotFound();
        throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.NotAllowed);
      }

      let response = { cipherId: cipherOptions[0].id, userVerified: false };
      const masterPasswordRepromptRequired = cipherOptions.some(
        (cipher) => cipher.reprompt !== CipherRepromptType.None,
      );

      if (
        this.requiresUserVerificationPrompt(params, cipherOptions, masterPasswordRepromptRequired)
      ) {
        response = await userInterfaceSession.pickCredential({
          cipherIds: cipherOptions.map((cipher) => cipher.id),
          userVerification: params.requireUserVerification,
          assumeUserPresence: params.assumeUserPresence,
          masterPasswordRepromptRequired,
        });
      }

      const selectedCipherId = response.cipherId;
      const userVerified = response.userVerified;
      let selectedCipher = cipherOptions.find((c) => c.id === selectedCipherId);

      if (selectedCipher === undefined) {
        this.logService?.error(
          `[Fido2Authenticator] Aborting because the selected credential could not be found.`,
        );
        throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.NotAllowed);
      }

      if (
        !userVerified &&
        (params.requireUserVerification || selectedCipher.reprompt !== CipherRepromptType.None)
      ) {
        this.logService?.warning(
          `[Fido2Authenticator] Aborting because user verification was unsuccessful.`,
        );
        throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.NotAllowed);
      }

      // A leased view can change or end while the user picks, so read it again. The sign-in
      // changes a copy; the leased view stays the original of a save.
      let leasedOriginal: CipherView | undefined;
      if (this.leasedViews.has(selectedCipher)) {
        const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
        leasedOriginal = this.revealedCipherService.get(userId, selectedCipherId as CipherId);
        if (leasedOriginal == null) {
          this.logService?.warning(`[Fido2Authenticator] Aborting because the lease ended.`);
          throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.NotAllowed);
        }
        selectedCipher = CipherView.fromJSON(JSON.parse(JSON.stringify(leasedOriginal)));
      }

      try {
        const selectedFido2Credential = selectedCipher.login.fido2Credentials[0];
        const selectedCredentialId = selectedFido2Credential.credentialId;

        if (selectedFido2Credential.counter > 0) {
          ++selectedFido2Credential.counter;
        }

        selectedCipher.localData = {
          ...selectedCipher.localData,
          lastUsedDate: new Date().getTime(),
        };

        if (selectedFido2Credential.counter > 0) {
          const activeUserId = await firstValueFrom(
            this.accountService.activeAccount$.pipe(getUserId),
          );
          await this.cipherService.updateWithServer(selectedCipher, activeUserId, leasedOriginal);
          if (leasedOriginal != null) {
            void this.revealedCipherService.refresh(activeUserId, selectedCipherId as CipherId);
          }
        }

        const authenticatorData = await generateAuthData({
          rpId: selectedFido2Credential.rpId,
          credentialId: parseCredentialId(selectedCredentialId),
          counter: selectedFido2Credential.counter,
          userPresence: true,
          userVerification: userVerified,
        });

        const { privateKey, algorithm } =
          await getPrivateKeyFromFido2Credential(selectedFido2Credential);

        const signature = await generateSignature({
          authData: authenticatorData,
          clientDataHash: params.hash,
          privateKey,
          algorithm,
        });

        return {
          authenticatorData,
          selectedCredential: {
            id: parseCredentialId(selectedCredentialId),
            userHandle: Fido2Utils.stringToArray(selectedFido2Credential.userHandle),
          },
          signature,
        };
      } catch (error) {
        this.logService?.error(
          `[Fido2Authenticator] Aborting because of unknown error when asserting credential: ${error}`,
        );
        throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.Unknown);
      }
    } finally {
      userInterfaceSession.close();
    }
  }

  private async findCredential(
    params: Fido2AuthenticatorGetAssertionParams,
    cipherOptions: CipherView[],
  ) {
    if (params.allowCredentialDescriptorList?.length > 0) {
      cipherOptions = await this.findCredentialsById(
        params.allowCredentialDescriptorList,
        params.rpId,
      );
    } else {
      cipherOptions = await this.findCredentialsByRp(params.rpId);
    }
    return cipherOptions;
  }

  private requiresUserVerificationPrompt(
    params: Fido2AuthenticatorGetAssertionParams,
    cipherOptions: CipherView[],
    masterPasswordRepromptRequired: boolean,
  ): boolean {
    return (
      params.requireUserVerification ||
      !params.assumeUserPresence ||
      cipherOptions.length > 1 ||
      cipherOptions.length === 0 ||
      masterPasswordRepromptRequired
    );
  }

  async silentCredentialDiscovery(rpId: string): Promise<Fido2CredentialView[]> {
    const credentials = await this.findCredentialsByRp(rpId);
    return credentials.map((c) => c.login.fido2Credentials[0]);
  }

  /** Finds existing credentials and returns the `cipherId` for each one */
  private async findExcludedCredentials(
    credentials: PublicKeyCredentialDescriptor[],
  ): Promise<string[]> {
    const ids: string[] = [];

    for (const credential of credentials) {
      try {
        ids.push(guidToStandardFormat(credential.id));
        // eslint-disable-next-line no-empty
      } catch {}
    }

    if (ids.length === 0) {
      return [];
    }

    const activeUserId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    const ciphers = await this.passkeyCiphers(activeUserId);
    return ciphers
      .filter(
        (cipher) =>
          cipher.organizationId == undefined &&
          ids.includes(cipher.login.fido2Credentials[0].credentialId),
      )
      .map((cipher) => cipher.id);
  }

  private async findCredentialsById(
    credentials: PublicKeyCredentialDescriptor[],
    rpId: string,
  ): Promise<CipherView[]> {
    if (credentials.length === 0) {
      return [];
    }

    const activeUserId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    const ciphers = await this.passkeyCiphers(activeUserId);
    return ciphers.filter(
      (cipher) =>
        cipher.login.fido2Credentials[0].rpId === rpId &&
        credentials.some((credential) =>
          compareCredentialIds(
            credential.id,
            parseCredentialId(cipher.login.fido2Credentials[0].credentialId),
          ),
        ),
    );
  }

  /**
   * Login ciphers holding a passkey, fully decrypted: the stored ciphers, then the leased views of
   * restricted ones. A stored copy of the same ID wins. Picked on list views first, so a passkey
   * lookup never decrypts the whole vault.
   */
  private async passkeyCiphers(userId: UserId): Promise<CipherView[]> {
    const listViews = await firstValueFrom(
      this.cipherService.cipherListViews$(userId).pipe(filterOutNullish()),
    );
    const ids = listViews
      .filter(isPasskeyLogin)
      .map((cipher) => CipherViewLikeUtils.getId(cipher))
      .filter((id) => id != null);

    const [stored, revealed] = await Promise.all([
      this.cipherService.getAllDecryptedForIds(userId, ids),
      firstValueFrom(this.revealedCipherService.revealed$(userId)),
    ]);
    const storedIds = new Set(stored.map((cipher) => cipher.id));
    const leased = [...revealed.values()].filter(
      (cipher) => isPasskeyLogin(cipher) && !storedIds.has(cipher.id),
    );
    leased.forEach((cipher) => this.leasedViews.add(cipher));
    return stored.concat(leased);
  }

  private async findCredentialsByRp(rpId: string): Promise<CipherView[]> {
    const activeUserId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    const ciphers = await this.passkeyCiphers(activeUserId);
    return ciphers.filter(
      (cipher) =>
        cipher.login.fido2Credentials[0].rpId === rpId &&
        cipher.login.fido2Credentials[0].discoverable,
    );
  }
}

/** A login that holds a passkey and is not deleted. */
function isPasskeyLogin(cipher: CipherViewLike): boolean {
  return (
    CipherViewLikeUtils.getType(cipher) === CipherType.Login &&
    CipherViewLikeUtils.hasFido2Credentials(cipher) &&
    !CipherViewLikeUtils.isDeleted(cipher)
  );
}

async function createKeyPair(algorithm: EcdsaAlgorithm) {
  return await crypto.subtle.generateKey(
    {
      name: "ECDSA",
      namedCurve: algorithm.curve,
    },
    true,
    KeyUsages,
  );
}

async function createKeyView(
  params: Fido2AuthenticatorMakeCredentialsParams,
  algorithm: EcdsaAlgorithm,
  keyValue: CryptoKey,
): Promise<Fido2CredentialView> {
  const keyParams = keyValue.algorithm as EcKeyAlgorithm;
  if (keyParams.name !== "ECDSA" || keyParams.namedCurve !== algorithm.curve) {
    throw new Fido2AuthenticatorError(Fido2AuthenticatorErrorCode.Unknown);
  }

  await SdkLoadService.Ready; // Required for SdkRandomNumberClient

  // ES256 keys are stored as PKCS#8 with keyAlgorithm "ECDSA", the format every client supports.
  // Keys of any other algorithm are stored as a COSE_Key with keyAlgorithm "COSE", so that clients
  // without support for the algorithm fail instead of misusing the key: they pass keyAlgorithm to
  // WebCrypto as the algorithm name, or parse keyValue as a P-256 PKCS#8 key, and both fail.
  let keyAlgorithm: Fido2CredentialView["keyAlgorithm"];
  let storedKey: Uint8Array<ArrayBuffer>;
  if (algorithm.id === Fido2AlgorithmIdentifier.ES256) {
    keyAlgorithm = "ECDSA";
    storedKey = new Uint8Array(await crypto.subtle.exportKey("pkcs8", keyValue));
  } else {
    keyAlgorithm = "COSE";
    storedKey = await encodeCoseKey(keyValue, algorithm);
  }

  const fido2Credential = new Fido2CredentialView();
  fido2Credential.credentialId = new SdkRandomNumberClient().gen_uuid();
  fido2Credential.keyType = "public-key";
  fido2Credential.keyAlgorithm = keyAlgorithm;
  fido2Credential.keyCurve = algorithm.curve;
  fido2Credential.keyValue = Fido2Utils.arrayToString(storedKey);
  fido2Credential.rpId = params.rpEntity.id;
  fido2Credential.userHandle = Fido2Utils.arrayToString(params.userEntity.id);
  fido2Credential.userName = params.userEntity.name;
  fido2Credential.counter = 0;
  fido2Credential.rpName = params.rpEntity.name;
  fido2Credential.userDisplayName = params.userEntity.displayName;
  fido2Credential.discoverable = params.requireResidentKey;
  fido2Credential.creationDate = new Date();

  return fido2Credential;
}

/**
 * Imports the stored private key of a credential. Throws if the stored key is in an unknown
 * format, uses an unsupported algorithm, or is malformed.
 */
async function getPrivateKeyFromFido2Credential(
  fido2Credential: Fido2CredentialView,
): Promise<{ privateKey: CryptoKey; algorithm: EcdsaAlgorithm }> {
  const keyBytes = Fido2Utils.stringToArray(fido2Credential.keyValue);
  // Stored credentials can hold values outside the declared type, e.g. formats from newer clients.
  const keyAlgorithm: string = fido2Credential.keyAlgorithm;
  switch (keyAlgorithm) {
    case "ECDSA":
      return await importPkcs8PrivateKey(keyBytes, fido2Credential.keyCurve);
    case "COSE":
      return await importCosePrivateKey(keyBytes, fido2Credential.keyCurve);
    default:
      throw new Error(`Unsupported key algorithm: ${keyAlgorithm}`);
  }
}

/** Imports an ECDSA private key stored as PKCS#8, whose curve is given by `keyCurve`. */
async function importPkcs8PrivateKey(keyBytes: Uint8Array<ArrayBuffer>, keyCurve: string) {
  const algorithm = algorithmByCurve(keyCurve);
  if (algorithm === undefined) {
    throw new Error(`Unsupported key curve: ${keyCurve}`);
  }
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    keyBytes,
    { name: "ECDSA", namedCurve: algorithm.curve } as EcKeyImportParams,
    true,
    KeyUsages,
  );
  return { privateKey, algorithm };
}

/**
 * Imports an EC2 private key stored as a COSE_Key. The algorithm comes from the key's alg
 * parameter, and `keyCurve` must name the curve of that algorithm.
 * https://www.rfc-editor.org/rfc/rfc9053#section-7.1.1
 */
async function importCosePrivateKey(keyBytes: Uint8Array<ArrayBuffer>, keyCurve: string) {
  let coseKey: unknown;
  try {
    coseKey = CBOR.decode(
      keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength),
    );
  } catch (error) {
    throw new Error(`Cannot decode COSE private key: ${error}`);
  }
  if (typeof coseKey !== "object" || coseKey === null || Array.isArray(coseKey)) {
    throw new Error("COSE private key is not a CBOR map");
  }

  // The decoder turns integer map keys into property names, so label -1 is the property "-1".
  // Only own properties count, so a map entry named "__proto__" cannot supply a parameter.
  const parameter = (label: number): unknown =>
    Object.prototype.hasOwnProperty.call(coseKey, label)
      ? (coseKey as Record<number, unknown>)[label]
      : undefined;

  const keyType = parameter(1);
  if (keyType !== CoseKeyTypeEc2) {
    throw new Error(`Unsupported COSE key type: ${keyType}`);
  }
  const algorithmId = parameter(3);
  const algorithm = typeof algorithmId === "number" ? algorithmById(algorithmId) : undefined;
  if (algorithm === undefined) {
    throw new Error(`Unsupported COSE key algorithm: ${algorithmId}`);
  }
  const curve = parameter(-1);
  if (curve !== algorithm.coseCurve) {
    throw new Error(`COSE key curve ${curve} does not match algorithm ${algorithm.id}`);
  }
  if (keyCurve !== algorithm.curve) {
    throw new Error(`Key curve ${keyCurve} does not match COSE key algorithm ${algorithm.id}`);
  }

  const keyComponent = (label: number, name: string): string => {
    const value = parameter(label);
    if (!(value instanceof Uint8Array) || value.length !== algorithm.coordinateLength) {
      throw new Error(
        `COSE key parameter ${name} is not a byte string of ${algorithm.coordinateLength} bytes`,
      );
    }
    return Fido2Utils.arrayToString(new Uint8Array(value));
  };
  const jwk: JsonWebKey = {
    kty: "EC",
    crv: algorithm.curve,
    x: keyComponent(-2, "x"),
    y: keyComponent(-3, "y"),
    d: keyComponent(-4, "d"),
  };

  const privateKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: algorithm.curve } as EcKeyImportParams,
    true,
    KeyUsages,
  );
  return { privateKey, algorithm };
}

interface AuthDataParams {
  rpId: string;
  credentialId: BufferSource;
  userPresence: boolean;
  userVerification: boolean;
  counter: number;
  keyPair?: CryptoKeyPair;
  algorithm?: EcdsaAlgorithm;
}

async function generateAuthData(params: AuthDataParams) {
  const authData: Array<number> = [];

  const rpIdHash = new Uint8Array(
    await crypto.subtle.digest(
      { name: "SHA-256" },
      Utils.fromByteStringToArray(params.rpId) as BufferSource,
    ),
  );
  authData.push(...rpIdHash);

  const flags = authDataFlags({
    extensionData: false,
    attestationData: params.keyPair != undefined,
    backupEligibility: true,
    backupState: true, // Credentials are always synced
    userVerification: params.userVerification,
    userPresence: params.userPresence,
  });
  authData.push(flags);

  // add 4 bytes of counter - we use time in epoch seconds as monotonic counter
  // TODO: Consider changing this to a cryptographically safe random number
  const counter = params.counter;
  authData.push(
    ((counter & 0xff000000) >> 24) & 0xff,
    ((counter & 0x00ff0000) >> 16) & 0xff,
    ((counter & 0x0000ff00) >> 8) & 0xff,
    counter & 0x000000ff,
  );

  if (params.keyPair) {
    // attestedCredentialData
    const attestedCredentialData: Array<number> = [];

    attestedCredentialData.push(...AAGUID);

    // credentialIdLength (2 bytes) and credential Id
    const rawId = Fido2Utils.bufferSourceToUint8Array(params.credentialId);
    const credentialIdLength = [(rawId.length - (rawId.length & 0xff)) / 256, rawId.length & 0xff];
    attestedCredentialData.push(...credentialIdLength);
    attestedCredentialData.push(...rawId);

    // credential public key - convert to array from CBOR encoded COSE key
    const coseBytes = await encodeCoseKey(params.keyPair.publicKey, params.algorithm);
    attestedCredentialData.push(...coseBytes);

    authData.push(...attestedCredentialData);
  }

  return new Uint8Array(authData);
}

/**
 * Encodes an EC2 key as a COSE_Key in CTAP2 canonical CBOR. For a private key, the COSE_Key also
 * holds the private scalar d (label -4).
 * https://www.rfc-editor.org/rfc/rfc9053#section-7.1.1
 *
 * P-256 public key: a5 01 02 03 26 20 01 21 58 20 <x> 22 58 20 <y>
 *                   {1: 2, 3: -7, -1: 1, -2: x, -3: y}
 * P-384 private key: a6 01 02 03 38 22 20 02 21 58 30 <x> 22 58 30 <y> 23 58 30 <d>
 *                    {1: 2, 3: -35, -1: 2, -2: x, -3: y, -4: d}
 */
async function encodeCoseKey(key: CryptoKey, algorithm: EcdsaAlgorithm) {
  const jwk = await crypto.subtle.exportKey("jwk", key);
  const x = Utils.fromUrlB64ToArray(jwk.x);
  const y = Utils.fromUrlB64ToArray(jwk.y);
  if (x.length !== algorithm.coordinateLength || y.length !== algorithm.coordinateLength) {
    throw new Error("Unexpected public key coordinate length");
  }
  const d = key.type === "private" ? Utils.fromUrlB64ToArray(jwk.d) : undefined;
  if (d !== undefined && d.length !== algorithm.coordinateLength) {
    throw new Error("Unexpected private key length");
  }

  // `cbor-redux` can't encode CTAP2 canonical CBOR, so the map is built by hand.
  // Keys sort by their encoded bytes: 1, 3, -1, -2, -3, -4.
  // For the supported curves, x, y and d all have the same length.
  const byteStringHeader = [CborByteStringOneByteLength, algorithm.coordinateLength];
  const publicKeyEntries = [
    ...[0x01, CoseKeyTypeEc2],
    ...[0x03, ...cborNegativeInt(algorithm.id)],
    ...[0x20, algorithm.coseCurve],
    ...[0x21, ...byteStringHeader, ...x],
    ...[0x22, ...byteStringHeader, ...y],
  ];
  if (d === undefined) {
    return new Uint8Array([CborMapOf5, ...publicKeyEntries]);
  }
  return new Uint8Array([CborMapOf6, ...publicKeyEntries, ...[0x23, ...byteStringHeader, ...d]]);
}

/** CBOR major type 1 for -1..-256. Example: -7 → [0x26], -35 → [0x38, 0x22]. */
function cborNegativeInt(value: number): number[] {
  const argument = -1 - value;
  if (argument < CborDirectArgumentLimit) {
    return [CborNegativeIntMajorType | argument];
  }
  return [CborNegativeIntMajorType | CborOneByteArgument, argument];
}

interface SignatureParams {
  authData: Uint8Array;
  clientDataHash: BufferSource;
  privateKey: CryptoKey;
  algorithm: EcdsaAlgorithm;
}

async function generateSignature(params: SignatureParams) {
  const sigBase = new Uint8Array([
    ...params.authData,
    ...Fido2Utils.bufferSourceToUint8Array(params.clientDataHash),
  ]);
  const p1363_signature = new Uint8Array(
    await crypto.subtle.sign(
      {
        name: "ECDSA",
        hash: { name: params.algorithm.hash },
      },
      params.privateKey,
      sigBase,
    ),
  );

  const asn1Der_signature = p1363ToDer(p1363_signature, params.algorithm.sigAlg);

  return asn1Der_signature;
}

interface Flags {
  extensionData: boolean;
  attestationData: boolean;
  backupEligibility: boolean;
  backupState: boolean;
  userVerification: boolean;
  userPresence: boolean;
}

function authDataFlags(options: Flags): number {
  let flags = 0;

  if (options.extensionData) {
    flags |= 0b1000000;
  }

  if (options.attestationData) {
    flags |= 0b01000000;
  }

  if (options.backupEligibility) {
    flags |= 0b00001000;
  }

  if (options.backupState) {
    flags |= 0b00010000;
  }

  if (options.userVerification) {
    flags |= 0b00000100;
  }

  if (options.userPresence) {
    flags |= 0b00000001;
  }

  return flags;
}
