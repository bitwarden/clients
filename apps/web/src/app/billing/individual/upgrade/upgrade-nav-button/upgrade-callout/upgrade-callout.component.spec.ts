import { ComponentFixture, TestBed } from "@angular/core/testing";
import { BehaviorSubject } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";

import { UpgradeFlowService } from "../../services/upgrade-flow.service";

import { UpgradeCalloutComponent } from "./upgrade-callout.component";

describe("UpgradeCalloutComponent", () => {
  const userId = "user-1" as UserId;
  let fixture: ComponentFixture<UpgradeCalloutComponent>;
  let activeAccount$: BehaviorSubject<Account | null>;
  let calloutDismissed$: BehaviorSubject<boolean>;
  let trialEndPending$: BehaviorSubject<boolean>;
  let trialEndPendingFor: jest.Mock;

  const callout = () => fixture.nativeElement.querySelector("bit-callout");
  const render = () => {
    fixture = TestBed.createComponent(UpgradeCalloutComponent);
    fixture.detectChanges();
  };

  beforeEach(async () => {
    activeAccount$ = new BehaviorSubject<Account | null>({ id: userId } as Account);
    calloutDismissed$ = new BehaviorSubject(false);
    trialEndPending$ = new BehaviorSubject(false);
    trialEndPendingFor = jest.fn(() => trialEndPending$);

    await TestBed.configureTestingModule({
      imports: [UpgradeCalloutComponent],
      providers: [
        { provide: AccountService, useValue: { activeAccount$ } },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        {
          provide: PremiumTrialEndPromptService,
          useValue: { trialEndPending$: trialEndPendingFor },
        },
        {
          provide: UpgradeFlowService,
          useValue: { calloutDismissed$, dismissCallout: jest.fn(), upgrade: jest.fn() },
        },
      ],
    }).compileComponents();
  });

  it("shows the callout when it is not dismissed and no ended trial is pending", () => {
    render();

    expect(callout()).not.toBeNull();
    expect(trialEndPendingFor).toHaveBeenCalledWith(userId);
  });

  it("hides the callout while an ended trial is pending", () => {
    trialEndPending$.next(true);
    render();

    expect(callout()).toBeNull();
  });

  it("hides the callout once it is dismissed", () => {
    calloutDismissed$.next(true);
    render();

    expect(callout()).toBeNull();
  });

  it("does not look up a trial when no account is active", () => {
    activeAccount$.next(null);
    render();

    expect(callout()).not.toBeNull();
    expect(trialEndPendingFor).not.toHaveBeenCalled();
  });
});
