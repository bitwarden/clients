import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { FingerprintDialogComponent } from "@bitwarden/angular/auth/fingerprint-dialog";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DialogService } from "@bitwarden/components";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { LegacyCompatKeyService } from "@bitwarden/legacy-crypto";

import { FingerprintPhraseService } from "./fingerprint-phrase.service";

describe("FingerprintPhraseService", () => {
  const userId = "user-id" as UserId;

  let service: FingerprintPhraseService;
  let keyService: MockProxy<KeyService>;
  let legacyCompatKeyService: MockProxy<LegacyCompatKeyService>;
  let dialogService: MockProxy<DialogService>;
  let logService: MockProxy<LogService>;

  beforeEach(() => {
    keyService = mock<KeyService>();
    legacyCompatKeyService = mock<LegacyCompatKeyService>();
    dialogService = mock<DialogService>();
    logService = mock<LogService>();

    TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: KeyService, useValue: keyService },
        { provide: LegacyCompatKeyService, useValue: legacyCompatKeyService },
        { provide: DialogService, useValue: dialogService },
        { provide: LogService, useValue: logService },
      ],
    });
    service = TestBed.inject(FingerprintPhraseService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("opens the fingerprint dialog with the active user's fingerprint", async () => {
    const publicKey = new Uint8Array([1, 2, 3]);
    const fingerprint = ["alpha", "bravo"];
    keyService.userPublicKey$.mockReturnValue(of(publicKey as any));
    legacyCompatKeyService.getFingerprint.mockResolvedValue(fingerprint);
    const openSpy = jest
      .spyOn(FingerprintDialogComponent, "open")
      .mockReturnValue({ closed: of(undefined) } as unknown as DialogRef<unknown>);

    await service.open();

    expect(keyService.userPublicKey$).toHaveBeenCalledWith(userId);
    expect(legacyCompatKeyService.getFingerprint).toHaveBeenCalledWith(userId, publicKey);
    expect(openSpy).toHaveBeenCalledWith(dialogService, { fingerprint });
  });

  it("logs an error without key material or user id when no public key is available", async () => {
    keyService.userPublicKey$.mockReturnValue(of(null));
    const openSpy = jest.spyOn(FingerprintDialogComponent, "open");

    await service.open();

    expect(openSpy).not.toHaveBeenCalled();
    expect(legacyCompatKeyService.getFingerprint).not.toHaveBeenCalled();
    expect(logService.error).toHaveBeenCalledTimes(1);
    expect(logService.error.mock.calls[0][0]).not.toContain(userId);
  });

  it("returns the active user's phrase without opening a dialog", async () => {
    const publicKey = new Uint8Array([1, 2, 3]);
    keyService.userPublicKey$.mockReturnValue(of(publicKey as any));
    legacyCompatKeyService.getFingerprint.mockResolvedValue(["alpha", "bravo"]);
    const openSpy = jest.spyOn(FingerprintDialogComponent, "open");

    await expect(service.phrase()).resolves.toEqual(["alpha", "bravo"]);

    expect(legacyCompatKeyService.getFingerprint).toHaveBeenCalledWith(userId, publicKey);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("returns no phrase when no public key is available", async () => {
    keyService.userPublicKey$.mockReturnValue(of(null));

    await expect(service.phrase()).resolves.toBeUndefined();
  });
});
