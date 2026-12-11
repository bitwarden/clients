import { ComponentFixture, TestBed } from "@angular/core/testing";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { PremiumTrialEmptyVaultDescriptionComponent } from "./premium-trial-empty-vault-description.component";

describe("PremiumTrialEmptyVaultDescriptionComponent", () => {
  let fixture: ComponentFixture<PremiumTrialEmptyVaultDescriptionComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PremiumTrialEmptyVaultDescriptionComponent],
      providers: [{ provide: I18nService, useValue: { t: (key: string) => key } }],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumTrialEmptyVaultDescriptionComponent);
    fixture.detectChanges();
  });

  it("points a trial user at adding items, in the trial's wording", () => {
    const host: HTMLElement = fixture.nativeElement;

    expect(host.textContent!.trim()).toBe("premiumTrialEmptyVaultBody");
    expect(host.getAttribute("data-testid")).toBe("premium-trial-empty-vault-body");
  });
});
