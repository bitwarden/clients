import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter, Router, RouterModule } from "@angular/router";
import { BehaviorSubject, Observable, of } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { NudgesService } from "@bitwarden/angular/vault";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  BerryComponent,
  BottomNavigationComponent,
  BottomNavItemComponent,
} from "@bitwarden/components";
import { SendPolicyService } from "@bitwarden/send-ui";
import { I18nPipe } from "@bitwarden/ui-common";
import { VAULT_BASE_ROUTE } from "@bitwarden/vault";

import {
  PremiumTrialBerry,
  PremiumTrialBerryService,
} from "../billing/popup/premium-trial/premium-trial-berry.service";
import { HealthAccessService } from "../dirt/health/popup/services/health-access.service";
import { PopupTabNavigationComponent } from "../platform/popup/layout/popup-tab-navigation.component";
import { VaultPopupListTableFiltersService } from "../vault/popup/services/vault-popup-list-table-filters.service";

import { TabsV2Component } from "./tabs-v2.component";

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class BlankPageComponent {}

describe("TabsV2Component", () => {
  let fixture: ComponentFixture<TabsV2Component>;
  let trialPromptSubscribers: number;
  let trialBerries$: BehaviorSubject<ReadonlySet<PremiumTrialBerry>>;
  let healthHasBeenOpened$: BehaviorSubject<boolean>;
  let clearForUrl: jest.Mock;

  beforeEach(async () => {
    trialBerries$ = new BehaviorSubject<ReadonlySet<PremiumTrialBerry>>(new Set());
    healthHasBeenOpened$ = new BehaviorSubject<boolean>(true);
    clearForUrl = jest.fn().mockResolvedValue(undefined);
    trialPromptSubscribers = 0;
    const promptWhenTrialEnds$ = new Observable<void>(() => {
      trialPromptSubscribers++;
      return () => trialPromptSubscribers--;
    });

    await TestBed.configureTestingModule({
      declarations: [TabsV2Component],
      imports: [
        BerryComponent,
        BottomNavigationComponent,
        BottomNavItemComponent,
        I18nPipe,
        PopupTabNavigationComponent,
        RouterModule,
      ],
      providers: [
        provideRouter([{ path: "tabs/:tab", component: BlankPageComponent }]),
        { provide: I18nService, useValue: { t: (key: string) => key } },
        {
          provide: PremiumTrialBerryService,
          useValue: { visible$: () => trialBerries$, clearForUrl },
        },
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
          useValue: {
            healthEnabled$: () => of(true),
            healthHasBeenOpened$: () => healthHasBeenOpened$,
          },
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
    }).compileComponents();

    fixture = TestBed.createComponent(TabsV2Component);
  });

  it("watches for a trial prompt that is due while any tab is showing", () => {
    expect(trialPromptSubscribers).toBe(1);
  });

  it("stops watching when the tabs are left", () => {
    fixture.destroy();

    expect(trialPromptSubscribers).toBe(0);
  });

  describe("reverse Premium trial dots", () => {
    const render = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    /** The dot on a tab, as the variant of its berry; `null` when the tab has none. */
    const berryOn = (page: string): string | null => {
      const tab = (fixture.nativeElement as HTMLElement).querySelector(
        `bit-bottom-nav-item[data-nav-page="${page}"]`,
      )!;
      const berry = tab.querySelector("bit-berry");
      if (berry == null) {
        return null;
      }
      return berry.querySelector("bit-pulse") != null ? "premium" : "danger";
    };
    const titleOf = (page: string) =>
      (fixture.nativeElement as HTMLElement)
        .querySelector(`bit-bottom-nav-item[data-nav-page="${page}"] button`)!
        .getAttribute("aria-label");

    it("leaves the tabs alone when no dot is due", async () => {
      await render();

      expect(berryOn("/tabs/send")).toBeNull();
      expect(berryOn("/tabs/health")).toBeNull();
    });

    it("puts a teal dot on the Send tab when its dot is due", async () => {
      trialBerries$.next(new Set([PremiumTrialBerry.SendTab]));
      await render();

      expect(berryOn("/tabs/send")).toBe("premium");
      expect(berryOn("/tabs/health")).toBeNull();
    });

    it("puts a teal dot on the Health tab when its dot is due", async () => {
      trialBerries$.next(new Set([PremiumTrialBerry.HealthTab]));
      await render();

      expect(berryOn("/tabs/health")).toBe("premium");
      expect(berryOn("/tabs/send")).toBeNull();
    });

    it("turns Health's own red dot teal when the trial's dot is due too", async () => {
      healthHasBeenOpened$.next(false);
      trialBerries$.next(new Set([PremiumTrialBerry.HealthTab]));
      await render();

      expect(berryOn("/tabs/health")).toBe("premium");
      expect(
        (fixture.nativeElement as HTMLElement).querySelectorAll(
          'bit-bottom-nav-item[data-nav-page="/tabs/health"] bit-berry',
        ),
      ).toHaveLength(1);
    });

    it("keeps Health's own red dot when the trial has none due", async () => {
      healthHasBeenOpened$.next(false);
      await render();

      expect(berryOn("/tabs/health")).toBe("danger");
    });

    it("does not announce a teal dot as a notification", async () => {
      trialBerries$.next(new Set([PremiumTrialBerry.SendTab]));
      await render();

      expect(titleOf("/tabs/send")).toBe("send");
    });

    it("tells the trial which tab the popup opened on", () => {
      expect(clearForUrl).toHaveBeenCalledWith("user-1", TestBed.inject(Router).url);
    });

    it("tells the trial each tab the user moves to", async () => {
      await TestBed.inject(Router).navigateByUrl("/tabs/health");
      // Each visit is recorded in turn, after the one before it has been written.
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(clearForUrl).toHaveBeenLastCalledWith("user-1", "/tabs/health");
    });
  });
});
