import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { SubscriptionChangesBlockedCalloutComponent } from "./subscription-changes-blocked-callout.component";

describe("SubscriptionChangesBlockedCalloutComponent", () => {
  let fixture: ComponentFixture<SubscriptionChangesBlockedCalloutComponent>;
  let element: HTMLElement;

  beforeEach(() => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    TestBed.configureTestingModule({
      imports: [SubscriptionChangesBlockedCalloutComponent],
      providers: [{ provide: I18nService, useValue: i18nService }],
    });

    fixture = TestBed.createComponent(SubscriptionChangesBlockedCalloutComponent);
    fixture.detectChanges();
    element = fixture.nativeElement;
  });

  it("shows the scheduled-update message", () => {
    expect(element.textContent).toContain("subscriptionChangesBlocked");
  });

  it("renders as a warning callout", () => {
    expect(element.querySelector("bit-callout")?.getAttribute("type")).toBe("warning");
  });

  it("links to the support contact page in a new tab", () => {
    const link = element.querySelector("a");

    expect([link?.getAttribute("href"), link?.getAttribute("target")]).toEqual([
      "https://bitwarden.com/contact/",
      "_blank",
    ]);
  });

  it("labels the link Contact support", () => {
    expect(element.querySelector("a")?.textContent?.trim()).toBe("contactSupportSentenceCase");
  });
});
