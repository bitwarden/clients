import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { VerificationType } from "@bitwarden/common/auth/enums/verification-type";
import { SecretVerificationRequest } from "@bitwarden/common/auth/models/request/secret-verification.request";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { DialogRef, ToastService } from "@bitwarden/components";

import { PurgeVaultDialogComponent } from "./purge-vault-dialog.component";

describe("PurgeVaultDialogComponent", () => {
  const verification = { type: VerificationType.MasterPassword, secret: "secret" } as const;

  let component: PurgeVaultDialogComponent;
  let apiService: MockProxy<ApiService>;
  let userVerificationService: MockProxy<UserVerificationService>;
  let syncService: MockProxy<SyncService>;
  let dialogRef: MockProxy<DialogRef>;
  let toastService: MockProxy<ToastService>;
  const request = new SecretVerificationRequest();

  beforeEach(async () => {
    apiService = mock<ApiService>();
    userVerificationService = mock<UserVerificationService>();
    userVerificationService.buildRequest.mockResolvedValue(request);
    syncService = mock<SyncService>();
    dialogRef = mock<DialogRef>();
    toastService = mock<ToastService>();

    await TestBed.configureTestingModule({
      imports: [PurgeVaultDialogComponent],
      providers: [
        { provide: ApiService, useValue: apiService },
        { provide: UserVerificationService, useValue: userVerificationService },
        { provide: SyncService, useValue: syncService },
        { provide: DialogRef, useValue: dialogRef },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    })
      .overrideComponent(PurgeVaultDialogComponent, { set: { template: "", imports: [] } })
      .compileComponents();

    component = TestBed.createComponent(PurgeVaultDialogComponent).componentInstance;
  });

  it("does not purge until the user has verified", async () => {
    await component["submit"]();

    expect(apiService.postPurgeCiphers).not.toHaveBeenCalled();
  });

  it("purges the individual vault with the verified request, then syncs and closes", async () => {
    component["form"].setValue({ verification });

    await component["submit"]();

    expect(userVerificationService.buildRequest).toHaveBeenCalledWith(verification);
    expect(apiService.postPurgeCiphers).toHaveBeenCalledWith(request);
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "vaultPurged" }),
    );
    expect(syncService.fullSync).toHaveBeenCalledWith(true);
    expect(dialogRef.close).toHaveBeenCalled();
  });

  it("flags an invalid secret and keeps the dialog open when verification fails", async () => {
    component["form"].setValue({ verification });
    apiService.postPurgeCiphers.mockRejectedValue(new ErrorResponse({}, 400));

    await expect(component["submit"]()).rejects.toBeInstanceOf(ErrorResponse);

    expect(component["invalidSecret"]()).toBe(true);
    expect(toastService.showToast).not.toHaveBeenCalled();
    expect(syncService.fullSync).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });
});
