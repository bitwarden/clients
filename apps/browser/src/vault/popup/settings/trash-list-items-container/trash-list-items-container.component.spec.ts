import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { DialogService, ToastService } from "@bitwarden/components";
import { PasswordRepromptService } from "@bitwarden/vault";

import { PopupCipherViewLike } from "../../views/popup-cipher.view";

import { TrashListItemsContainerComponent } from "./trash-list-items-container.component";

describe("TrashListItemsContainerComponent", () => {
  let fixture: ComponentFixture<TrashListItemsContainerComponent>;
  const userId = "user-id" as UserId;
  const cipherAuthorizationService = mock<CipherAuthorizationService>();
  const cipherService = mock<CipherService>();
  const revealedCipherService = mock<RevealedCipherService>();

  const trashedCipher = Object.assign(new CipherView(), {
    id: "trashed" as CipherId,
    name: "Trashed item",
    deletedDate: new Date(),
  }) as PopupCipherViewLike;

  beforeEach(async () => {
    jest.clearAllMocks();
    cipherAuthorizationService.canDeleteCipher$.mockReturnValue(of(true));

    await TestBed.configureTestingModule({
      imports: [TrashListItemsContainerComponent],
      providers: [
        { provide: CipherAuthorizationService, useValue: cipherAuthorizationService },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: CipherService, useValue: cipherService },
        { provide: RevealedCipherService, useValue: revealedCipherService },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: PasswordRepromptService, useValue: mock<PasswordRepromptService>() },
        { provide: Router, useValue: { url: "/trash", navigate: jest.fn() } },
        {
          provide: EnvironmentService,
          useValue: { environment$: of({ getIconsUrl: (): string => null }) },
        },
        { provide: DomainSettingsService, useValue: { showFavicons$: of(false) } },
        { provide: ConfigService, useValue: { getFeatureFlag$: () => of(false) } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TrashListItemsContainerComponent);
    fixture.componentInstance.ciphers = [trashedCipher];
  });

  const moreOptionsButton = () => fixture.debugElement.query(By.css("button[bitIconButton]"));

  it("shows the row menu when the cipher can be restored", () => {
    cipherAuthorizationService.canRestoreCipher$.mockReturnValue(of(true));

    fixture.detectChanges();

    expect(cipherAuthorizationService.canRestoreCipher$).toHaveBeenCalledWith(trashedCipher);
    expect(moreOptionsButton()).not.toBeNull();
  });

  it("hides the row menu when the cipher cannot be restored", () => {
    cipherAuthorizationService.canRestoreCipher$.mockReturnValue(of(false));

    fixture.detectChanges();

    expect(moreOptionsButton()).toBeNull();
  });

  describe("restore", () => {
    it("refreshes the revealed view after restoring a revealed cipher", async () => {
      revealedCipherService.isRevealed.mockReturnValue(true);

      await fixture.componentInstance.restore(trashedCipher);

      expect(cipherService.restoreWithServer).toHaveBeenCalledWith("trashed", userId);
      expect(revealedCipherService.refresh).toHaveBeenCalledWith(userId, "trashed");
      expect(cipherService.restoreWithServer.mock.invocationCallOrder[0]).toBeLessThan(
        revealedCipherService.refresh.mock.invocationCallOrder[0],
      );
    });

    it("does not refresh when the cipher has no revealed view", async () => {
      revealedCipherService.isRevealed.mockReturnValue(false);

      await fixture.componentInstance.restore(trashedCipher);

      expect(cipherService.restoreWithServer).toHaveBeenCalled();
      expect(revealedCipherService.refresh).not.toHaveBeenCalled();
    });
  });
});
