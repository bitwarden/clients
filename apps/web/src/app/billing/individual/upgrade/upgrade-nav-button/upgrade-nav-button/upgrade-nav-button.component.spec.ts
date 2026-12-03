import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { UpgradeFlowService } from "../../services/upgrade-flow.service";

import { UpgradeNavButtonComponent } from "./upgrade-nav-button.component";

describe("UpgradeNavButtonComponent", () => {
  let fixture: ComponentFixture<UpgradeNavButtonComponent>;
  let upgradeFlowService: MockProxy<UpgradeFlowService>;

  beforeEach(async () => {
    upgradeFlowService = mock<UpgradeFlowService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key) => key);

    await TestBed.configureTestingModule({
      imports: [UpgradeNavButtonComponent],
      providers: [
        { provide: UpgradeFlowService, useValue: upgradeFlowService },
        { provide: I18nService, useValue: i18nService },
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
});
