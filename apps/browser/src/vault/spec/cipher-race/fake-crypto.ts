import { mock } from "jest-mock-extended";
import { BehaviorSubject, map } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { makeSymmetricCryptoKey } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherEncryptionService } from "@bitwarden/common/vault/abstractions/cipher-encryption.service";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CipherDecryptionKeys, KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports -- LocalBackedSessionStorageService takes these
import {
  EncryptService,
  EncString,
  KeyGenerationService,
  SymmetricCryptoKey,
} from "@bitwarden/legacy-crypto";
import { CipherListView } from "@bitwarden/sdk-internal";

import { PausableStep } from "./pause";
import { USERS } from "./test-data";

const KEYS = { userKey: {}, orgKeys: {} } as CipherDecryptionKeys;

/** The keys as one context sees them. `null` for a locked account. */
export type ContextKeys = Map<UserId, BehaviorSubject<CipherDecryptionKeys | null>>;

/** Keys and decryption, shared by all contexts. A decrypt returns the encrypted name as it is. */
export class FakeCrypto {
  /** How many decrypts started: one per list, and one per item for full views. */
  decrypts = 0;

  private readonly unlocked = new Set<UserId>(USERS);
  private readonly sessionValues = new Map<string, { keyId: string; value: string }>();

  constructor(private readonly decryptStep: PausableStep) {}

  isUnlocked(userId: UserId): boolean {
    return this.unlocked.has(userId);
  }

  lock(userId: UserId): void {
    this.unlocked.delete(userId);
  }

  unlock(userId: UserId): void {
    this.unlocked.add(userId);
  }

  keysOf(userId: UserId): CipherDecryptionKeys | null {
    return this.isUnlocked(userId) ? KEYS : null;
  }

  createKeys(): ContextKeys {
    return new Map(USERS.map((userId) => [userId, new BehaviorSubject(this.keysOf(userId))]));
  }

  createKeyService(keys: ContextKeys): KeyService {
    const service = mock<KeyService>();
    service.cipherDecryptionKeys$.mockImplementation((userId) => keys.get(userId)!);
    service.userKey$.mockImplementation((userId) =>
      keys.get(userId)!.pipe(map((value) => value?.userKey ?? null)),
    );
    return service;
  }

  createAuthService(keys: ContextKeys): AuthService {
    const service = mock<AuthService>();
    service.authStatusFor$.mockImplementation((userId) => keys.get(userId)!.pipe(map(statusOf)));
    return service;
  }

  createCipherEncryption(): CipherEncryptionService {
    const service = mock<CipherEncryptionService>();
    service.decryptManyWithFailures.mockImplementation(async (ciphers, userId) => {
      await this.startDecrypt(userId);
      return [ciphers.map(decryptedListView), []];
    });
    // `cipherViews$` decrypts one cipher at a time.
    service.decrypt.mockImplementation(async (cipher, userId) => {
      await this.startDecrypt(userId);
      return decryptedView(cipher);
    });
    return service;
  }

  createSessionKeys(): KeyGenerationService {
    const service = mock<KeyGenerationService>();
    service.createKeyWithPurpose.mockResolvedValue({
      salt: "",
      material: {} as any,
      derivedKey: makeSymmetricCryptoKey(64),
    });
    return service;
  }

  /** Encrypts to an opaque token. All service workers share it, like the key in session storage. */
  createSessionEncryption(): EncryptService {
    const service = mock<EncryptService>();
    service.encryptString.mockImplementation(async (value, key) => {
      const token = `2.${this.sessionValues.size}|${this.sessionValues.size}|${this.sessionValues.size}`;
      this.sessionValues.set(token, { keyId: idOf(key), value });
      return new EncString(token);
    });
    service.decryptString.mockImplementation(async (encString, key) => {
      const entry = this.sessionValues.get(encString.encryptedString!);
      if (entry == null || entry.keyId !== idOf(key)) {
        throw new Error("MAC comparison failed");
      }
      return entry.value;
    });
    return service;
  }

  private async startDecrypt(userId: UserId): Promise<void> {
    // The SDK has no client for a locked account.
    if (!this.isUnlocked(userId)) {
      throw new Error("The account is locked");
    }

    this.decrypts++;
    await this.decryptStep.run();
  }
}

function statusOf(keys: CipherDecryptionKeys | null): AuthenticationStatus {
  return keys == null ? AuthenticationStatus.Locked : AuthenticationStatus.Unlocked;
}

function idOf(key: SymmetricCryptoKey): string {
  return JSON.stringify(key.toJSON());
}

function decryptedListView(cipher: Cipher): CipherListView {
  return {
    id: cipher.id,
    name: cipher.name?.encryptedString,
    folderId: cipher.folderId,
    type: "secureNote",
  } as unknown as CipherListView;
}

function decryptedView(cipher: Cipher): CipherView {
  const view = new CipherView(cipher);
  view.name = cipher.name!.encryptedString!;
  view.edit = true;
  return view;
}
