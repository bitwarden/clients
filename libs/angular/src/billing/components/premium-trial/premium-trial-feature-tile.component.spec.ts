import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { PremiumTrialFeatureTileComponent } from "./premium-trial-feature-tile.component";

@Component({
  template: `
    <app-premium-trial-feature-tile data-testid="labelled"></app-premium-trial-feature-tile>
    <app-premium-trial-feature-tile
      decorative
      data-testid="decorative"
    ></app-premium-trial-feature-tile>
  `,
  imports: [PremiumTrialFeatureTileComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {}

describe("PremiumTrialFeatureTileComponent", () => {
  let fixture: ComponentFixture<HostComponent>;
  let trial$: BehaviorSubject<PremiumTrial | null>;

  const trial = (status: PremiumTrialStatus): PremiumTrial => ({
    endDate: new Date("2027-01-31T08:30:00.000Z"),
    status,
    daysRemaining: status === PremiumTrialStatus.Active ? 25 : 0,
    lengthDays: 30,
  });

  const host = (testId: string): HTMLElement =>
    fixture.debugElement.query(By.css(`[data-testid="${testId}"]`)).nativeElement;
  const tile = (testId: string): HTMLElement | null =>
    host(testId).querySelector('[data-testid="premium-trial-feature-tile"]');

  async function render() {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as Account);
    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.premiumTrial$.mockReturnValue(trial$);
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key) => key);

    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
  }

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(trial(PremiumTrialStatus.Active));
  });

  describe("during an active trial", () => {
    beforeEach(render);

    it("shows the diamond tile", () => {
      expect(tile("labelled")).not.toBeNull();
      expect(tile("labelled")!.querySelector(".bwi-premium")).not.toBeNull();
      expect(host("labelled").classList).not.toContain("tw-hidden");
    });

    it("names the tile for screen readers", () => {
      expect(tile("labelled")!.getAttribute("role")).toBe("img");
      expect(tile("labelled")!.getAttribute("aria-label")).toBe("premiumTrialIncluded");
      expect(tile("labelled")!.hasAttribute("aria-hidden")).toBe(false);
    });

    it("hides a decorative tile from screen readers", () => {
      expect(tile("decorative")).not.toBeNull();
      expect(tile("decorative")!.getAttribute("aria-hidden")).toBe("true");
      expect(tile("decorative")!.hasAttribute("role")).toBe(false);
      expect(tile("decorative")!.hasAttribute("aria-label")).toBe(false);
    });

    it("goes away when the trial ends", () => {
      trial$.next(trial(PremiumTrialStatus.Ended));
      fixture.detectChanges();

      expect(tile("labelled")).toBeNull();
      expect(host("labelled").classList).toContain("tw-hidden");
    });
  });

  it.each([
    ["the trial has ended", trial(PremiumTrialStatus.Ended)],
    ["the user has no trial to report", null],
  ])("renders nothing and takes no space when %s", async (_label, current) => {
    trial$.next(current);

    await render();

    expect(tile("labelled")).toBeNull();
    expect(host("labelled").classList).toContain("tw-hidden");
    expect(host("labelled").classList).not.toContain("tw-inline-flex");
  });
});
