import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { CoseAlgorithm } from "@bitwarden/common/auth/enums/cose-algorithm";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { WebauthnCredentialNoticeComponent } from "./webauthn-credential-notice.component";

describe("WebauthnCredentialNoticeComponent", () => {
  let fixture: ComponentFixture<WebauthnCredentialNoticeComponent>;
  let noticeFlag$: BehaviorSubject<boolean>;
  let configService: ReturnType<typeof mock<ConfigService>>;

  beforeEach(async () => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    noticeFlag$ = new BehaviorSubject(true);
    configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(noticeFlag$);

    await TestBed.configureTestingModule({
      imports: [WebauthnCredentialNoticeComponent],
      providers: [
        { provide: I18nService, useValue: i18nService },
        { provide: ConfigService, useValue: configService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(WebauthnCredentialNoticeComponent);
  });

  function noticeButton(): HTMLButtonElement | null {
    return fixture.nativeElement.querySelector("[data-testid='webauthn-credential-notice']");
  }

  it("reads the notice feature flag", () => {
    fixture.detectChanges();

    expect(configService.getFeatureFlag$).toHaveBeenCalledWith(
      FeatureFlag.PM48413_WebAuthnCredentialNotice,
    );
  });

  it.each([CoseAlgorithm.ES256, CoseAlgorithm.EdDSA])(
    "shows the notice button for algorithm %d",
    (algorithm) => {
      fixture.componentRef.setInput("algorithm", algorithm);
      fixture.componentRef.setInput("credentialName", "My key");
      fixture.detectChanges();

      expect(noticeButton()).not.toBeNull();
      expect(noticeButton()?.textContent?.replace(/\s+/g, " ").trim()).toBe(
        "webauthnCredentialNoticeBadge My key",
      );
    },
  );

  it("shows nothing when the feature flag is off", () => {
    noticeFlag$.next(false);
    fixture.componentRef.setInput("algorithm", CoseAlgorithm.ES256);
    fixture.detectChanges();

    expect(noticeButton()).toBeNull();
  });

  it.each([CoseAlgorithm.ES384, CoseAlgorithm.RS256, null, undefined])(
    "shows nothing for algorithm %p",
    (algorithm) => {
      fixture.componentRef.setInput("algorithm", algorithm);
      fixture.detectChanges();

      expect(noticeButton()).toBeNull();
    },
  );
});
