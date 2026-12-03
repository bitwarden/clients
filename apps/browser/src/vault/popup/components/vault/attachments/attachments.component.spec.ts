import { Component, input, ChangeDetectionStrategy } from "@angular/core";
import { ComponentFixture, TestBed, fakeAsync, tick } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { ActivatedRoute, Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { ButtonComponent } from "@bitwarden/components";
import { CipherAttachmentsComponent } from "@bitwarden/vault";

import { PopupFooterComponent } from "../../../../../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../../../../../platform/popup/layout/popup-header.component";
import { PopupRouterCacheService } from "../../../../../platform/popup/view-cache/popup-router-cache.service";

import { AttachmentsComponent } from "./attachments.component";

@Component({
  selector: "popup-header",
  template: `<ng-content></ng-content>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPopupHeaderComponent {
  readonly pageTitle = input<string>();
  readonly backAction = input<() => void>();
}

@Component({
  selector: "popup-footer",
  template: `<ng-content></ng-content>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPopupFooterComponent {
  readonly pageTitle = input<string>();
}

describe("AttachmentsComponent", () => {
  let component: AttachmentsComponent;
  let fixture: ComponentFixture<AttachmentsComponent>;
  const queryParams = new BehaviorSubject<{ cipherId: string }>({ cipherId: "5555-444-3333" });
  let cipherAttachment: CipherAttachmentsComponent;
  const navigate = jest.fn();
  const back = jest.fn().mockResolvedValue(undefined);
  const revealedCipherService = mock<RevealedCipherService>();

  const mockUserId = Utils.newGuid() as UserId;
  const accountService: FakeAccountService = mockAccountServiceWith(mockUserId);

  beforeEach(async () => {
    back.mockClear();
    navigate.mockClear();
    revealedCipherService.isRevealed.mockReset().mockReturnValue(false);
    revealedCipherService.refresh.mockReset().mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [AttachmentsComponent],
      providers: [
        { provide: LogService, useValue: mock<LogService>() },
        { provide: ConfigService, useValue: mock<ConfigService>() },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: CipherService, useValue: mock<CipherService>() },
        { provide: PopupRouterCacheService, useValue: { back } },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: Router, useValue: { navigate } },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParams,
          },
        },
        {
          provide: AccountService,
          useValue: accountService,
        },
        { provide: ApiService, useValue: mock<ApiService>() },
        { provide: OrganizationService, useValue: mock<OrganizationService>() },
        { provide: CipherAuthorizationService, useValue: mock<CipherAuthorizationService>() },
        { provide: RevealedCipherService, useValue: revealedCipherService },
      ],
    })
      .overrideComponent(AttachmentsComponent, {
        remove: {
          imports: [PopupHeaderComponent, PopupFooterComponent],
        },
        add: {
          imports: [MockPopupHeaderComponent, MockPopupFooterComponent],
        },
      })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(AttachmentsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    cipherAttachment = fixture.debugElement.query(
      By.directive(CipherAttachmentsComponent),
    ).componentInstance;
  });

  it("sets `cipherId` from query params", () => {
    expect(component.cipherId).toBe("5555-444-3333");
  });

  it("passes the submit button to the cipher attachments component", () => {
    const submitBtn = fixture.debugElement.queryAll(By.directive(ButtonComponent))[0]
      .componentInstance;

    expect(cipherAttachment.submitBtn()).toEqual(submitBtn);
  });

  it("navigates the user to the edit view `onUploadSuccess`", fakeAsync(() => {
    cipherAttachment.onUploadSuccess.emit();

    tick();

    expect(back).toHaveBeenCalledTimes(1);
  }));

  describe("revealed cipher", () => {
    const cipherId = "5555-444-3333" as CipherId;

    it("does not refresh a cipher that is not revealed", fakeAsync(() => {
      cipherAttachment.onUploadSuccess.emit();
      cipherAttachment.onRemoveSuccess.emit();
      tick();

      expect(revealedCipherService.isRevealed).toHaveBeenCalledWith(mockUserId, cipherId);
      expect(revealedCipherService.refresh).not.toHaveBeenCalled();
    }));

    it.each([
      ["upload", () => cipherAttachment.onUploadSuccess.emit()],
      ["removal", () => cipherAttachment.onRemoveSuccess.emit()],
    ])(
      "refreshes a revealed cipher after an attachment %s",
      fakeAsync((_: string, emit: () => void) => {
        revealedCipherService.isRevealed.mockReturnValue(true);

        emit();
        tick();

        expect(revealedCipherService.refresh).toHaveBeenCalledWith(mockUserId, cipherId);
      }),
    );

    it("navigates back after an upload only once the refresh ends", fakeAsync(() => {
      revealedCipherService.isRevealed.mockReturnValue(true);
      let endRefresh: () => void = () => {};
      revealedCipherService.refresh.mockReturnValue(
        new Promise<void>((resolve) => (endRefresh = resolve)),
      );

      cipherAttachment.onUploadSuccess.emit();
      tick();
      expect(back).not.toHaveBeenCalled();

      endRefresh();
      tick();
      expect(back).toHaveBeenCalledWith(true);
    }));

    it("waits for the refresh after a removal before the header goes back", fakeAsync(() => {
      revealedCipherService.isRevealed.mockReturnValue(true);
      let endRefresh: () => void = () => {};
      revealedCipherService.refresh.mockReturnValue(
        new Promise<void>((resolve) => (endRefresh = resolve)),
      );
      const header = fixture.debugElement.query(By.directive(MockPopupHeaderComponent))
        .componentInstance as MockPopupHeaderComponent;

      cipherAttachment.onRemoveSuccess.emit();
      void header.backAction()();
      tick();
      expect(back).not.toHaveBeenCalled();

      endRefresh();
      tick();
      expect(back).toHaveBeenCalledWith();
    }));
  });
});
