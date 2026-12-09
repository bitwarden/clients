import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { WebauthnCredentialNoticeComponent } from "./webauthn-credential-notice.component";

describe("WebauthnCredentialNoticeComponent", () => {
  let fixture: ComponentFixture<WebauthnCredentialNoticeComponent>;

  beforeEach(async () => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [WebauthnCredentialNoticeComponent],
      providers: [{ provide: I18nService, useValue: i18nService }],
    }).compileComponents();

    fixture = TestBed.createComponent(WebauthnCredentialNoticeComponent);
  });

  function noticeButton(): HTMLButtonElement | null {
    return fixture.nativeElement.querySelector("[data-testid='webauthn-credential-notice']");
  }

  it("shows the notice button with the credential name when the credential needs review", () => {
    fixture.componentRef.setInput("needsReview", true);
    fixture.componentRef.setInput("credentialName", "My key");
    fixture.detectChanges();

    expect(noticeButton()?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "webauthnCredentialNoticeBadge My key",
    );
  });

  it.each([false, undefined])("shows nothing when needsReview is %p", (needsReview) => {
    fixture.componentRef.setInput("needsReview", needsReview);
    fixture.detectChanges();

    expect(noticeButton()).toBeNull();
  });

  it("shows nothing by default", () => {
    fixture.detectChanges();

    expect(noticeButton()).toBeNull();
  });
});
