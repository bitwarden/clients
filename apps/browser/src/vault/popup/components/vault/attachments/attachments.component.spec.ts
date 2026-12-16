import { Component, input, ChangeDetectionStrategy } from "@angular/core";
import { ComponentFixture, TestBed, fakeAsync, tick } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { ActivatedRoute, Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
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

  const mockUserId = Utils.newGuid() as UserId;
  const accountService: FakeAccountService = mockAccountServiceWith(mockUserId);
  const premiumTrial$ = new BehaviorSubject<PremiumTrial | null>(null);
  const revealedCipherService = mock<RevealedCipherService>();

  beforeEach(async () => {
    back.mockClear();
    navigate.mockClear();
    premiumTrial$.next(null);
    revealedCipherService.isRevealed.mockReset().mockReturnValue(false);
    revealedCipherService.refresh.mockReset().mockResolvedValue();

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
        {
          provide: BillingAccountProfileStateService,
          useValue: { premiumTrial$: () => premiumTrial$ },
        },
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

  describe("reverse Premium trial", () => {
    const trial = (status: PremiumTrialStatus): PremiumTrial => ({
      endDate: new Date("2027-01-31T08:30:00.000Z"),
      status,
      daysRemaining: status === PremiumTrialStatus.Active ? 25 : 0,
      lengthDays: 30,
    });

    const tile = (): HTMLElement | null =>
      fixture.nativeElement.querySelector('[data-testid="premium-trial-feature-tile"]');
    const includedText = (): HTMLElement | null =>
      fixture.nativeElement.querySelector('[data-testid="attachments-included-in-trial"]');

    it("puts the diamond tile before the title and the trial text at the end of the header", () => {
      premiumTrial$.next(trial(PremiumTrialStatus.Active));
      fixture.detectChanges();

      expect(tile()).not.toBeNull();
      expect(tile()!.closest("app-premium-trial-feature-tile")!.getAttribute("slot")).toBe(
        "title-start",
      );
      expect(includedText()!.getAttribute("slot")).toBe("title-end");
      expect(includedText()!.textContent!.trim()).toBe("premiumTrialIncluded");
    });

    it("hides the tile from screen readers, as the text already says it", () => {
      premiumTrial$.next(trial(PremiumTrialStatus.Active));
      fixture.detectChanges();

      expect(tile()!.getAttribute("aria-hidden")).toBe("true");
      expect(tile()!.hasAttribute("aria-label")).toBe(false);
    });

    it.each([
      ["the user has no trial", null],
      ["the trial has ended", trial(PremiumTrialStatus.Ended)],
    ])("leaves the header as it is when %s", (_label, current) => {
      premiumTrial$.next(current);
      fixture.detectChanges();

      expect(tile()).toBeNull();
      expect(includedText()).toBeNull();
    });
  });
  describe("when the cipher is revealed", () => {
    const cipherId = "5555-444-3333" as CipherId;

    beforeEach(() => {
      revealedCipherService.isRevealed.mockReturnValue(true);
    });

    it("refreshes the revealed copy before navigating back after an upload", fakeAsync(() => {
      revealedCipherService.refresh.mockImplementation(async () => {
        expect(back).not.toHaveBeenCalled();
      });

      cipherAttachment.onUploadSuccess.emit();
      tick();

      expect(revealedCipherService.isRevealed).toHaveBeenCalledWith(mockUserId, cipherId);
      expect(revealedCipherService.refresh).toHaveBeenCalledWith(mockUserId, cipherId);
      expect(back).toHaveBeenCalledTimes(1);
    }));

    it("refreshes the revealed copy after a removal", fakeAsync(() => {
      cipherAttachment.onRemoveSuccess.emit();
      tick();

      expect(revealedCipherService.refresh).toHaveBeenCalledWith(mockUserId, cipherId);
      expect(back).not.toHaveBeenCalled();
    }));
  });

  it("does not refresh a cipher that is not revealed", fakeAsync(() => {
    cipherAttachment.onUploadSuccess.emit();
    cipherAttachment.onRemoveSuccess.emit();
    tick();

    expect(revealedCipherService.refresh).not.toHaveBeenCalled();
  }));
});
