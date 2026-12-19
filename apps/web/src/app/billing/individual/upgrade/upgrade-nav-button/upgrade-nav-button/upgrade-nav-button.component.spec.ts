import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { UpgradeFlowService } from "../../services/upgrade-flow.service";

import { UpgradeNavButtonComponent } from "./upgrade-nav-button.component";

describe("UpgradeNavButtonComponent", () => {
  let fixture: ComponentFixture<UpgradeNavButtonComponent>;
  let upgradeFlowService: MockProxy<UpgradeFlowService>;
  let featureBasedUpgradePaths$: BehaviorSubject<boolean>;

  beforeEach(async () => {
    upgradeFlowService = mock<UpgradeFlowService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key) => key);
    featureBasedUpgradePaths$ = new BehaviorSubject(true);
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(featureBasedUpgradePaths$);

    await TestBed.configureTestingModule({
      imports: [UpgradeNavButtonComponent],
      providers: [
        { provide: UpgradeFlowService, useValue: upgradeFlowService },
        { provide: I18nService, useValue: i18nService },
        { provide: ConfigService, useValue: configService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(UpgradeNavButtonComponent);
    fixture.detectChanges();
  });

  function button(): HTMLButtonElement {
    return fixture.nativeElement.querySelector("button");
  }

  it("labels the button 'upgradeYourPlan'", () => {
    expect(button().textContent.trim()).toBe("upgradeYourPlan");
  });

  it("starts the upgrade flow when clicked", () => {
    button().click();

    expect(upgradeFlowService.upgrade).toHaveBeenCalledTimes(1);
  });

  it("uses the brand pill style with the feature-based upgrade paths flag on", () => {
    expect(button().classList).toContain("tw-bg-bg-brand-softer");
    expect(button().classList).not.toContain("tw-bg-primary-100");
  });

  describe("with the feature-based upgrade paths flag off", () => {
    beforeEach(() => {
      featureBasedUpgradePaths$.next(false);
      fixture.detectChanges();
    });

    it("uses the original button style", () => {
      expect(button().classList).toContain("tw-bg-primary-100");
      expect(button().classList).not.toContain("tw-bg-bg-brand-softer");
    });

    it("labels the button 'upgradeYourPlan'", () => {
      expect(button().textContent.trim()).toBe("upgradeYourPlan");
    });

    it("starts the upgrade flow when clicked", () => {
      button().click();

      expect(upgradeFlowService.upgrade).toHaveBeenCalledTimes(1);
    });
  });
});
