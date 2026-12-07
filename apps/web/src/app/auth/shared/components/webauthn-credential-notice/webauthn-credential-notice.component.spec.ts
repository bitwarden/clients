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

  it("shows the notice button for an algorithm with a notice", () => {
    fixture.componentRef.setInput("algorithm", -7);
    fixture.componentRef.setInput("credentialName", "My key");
    fixture.detectChanges();

    expect(noticeButton()).not.toBeNull();
    expect(noticeButton()?.getAttribute("aria-label")).toBe("webauthnCredentialNoticeTitle My key");
  });

  it.each([-35, -257, null, undefined])("shows nothing for algorithm %p", (algorithm) => {
    fixture.componentRef.setInput("algorithm", algorithm);
    fixture.detectChanges();

    expect(noticeButton()).toBeNull();
  });
});
