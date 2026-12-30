import { signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Observable, of } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { NudgesService } from "@bitwarden/angular/vault";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { SendPolicyService } from "@bitwarden/send-ui";
import { VAULT_BASE_ROUTE } from "@bitwarden/vault";

import { HealthAccessService } from "../dirt/health/popup/services/health-access.service";
import { VaultPopupListTableFiltersService } from "../vault/popup/services/vault-popup-list-table-filters.service";

import { TabsV2Component } from "./tabs-v2.component";

describe("TabsV2Component", () => {
  let fixture: ComponentFixture<TabsV2Component>;
  let trialPromptSubscribers: number;

  beforeEach(async () => {
    trialPromptSubscribers = 0;
    const promptWhenTrialEnds$ = new Observable<void>(() => {
      trialPromptSubscribers++;
      return () => trialPromptSubscribers--;
    });

    await TestBed.configureTestingModule({
      declarations: [TabsV2Component],
      providers: [
        { provide: PremiumTrialEndPromptService, useValue: { promptWhenTrialEnds$ } },
        { provide: NudgesService, useValue: { hasActiveBadges$: () => of(false) } },
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
        {
          provide: AutofillSettingsServiceAbstraction,
          useValue: { showClipboardSettingUpdateNotification$: of(false) },
        },
        { provide: SendPolicyService, useValue: { disableSend$: of(false) } },
        {
          provide: HealthAccessService,
          useValue: { healthEnabled$: () => of(false), healthHasBeenOpened$: () => of(true) },
        },
        {
          provide: VaultPopupListTableFiltersService,
          useValue: {
            cachedVaultScopeId: signal(null),
            cachedVaultScopeCollection: signal(null),
          },
        },
        { provide: VAULT_BASE_ROUTE, useValue: ["/tabs", "vault"] },
      ],
    })
      // The bottom navigation is not under test.
      .overrideComponent(TabsV2Component, { set: { template: "" } })
      .compileComponents();

    fixture = TestBed.createComponent(TabsV2Component);
  });

  it("watches for a trial prompt that is due while any tab is showing", () => {
    expect(trialPromptSubscribers).toBe(1);
  });

  it("stops watching when the tabs are left", () => {
    fixture.destroy();

    expect(trialPromptSubscribers).toBe(0);
  });
});
