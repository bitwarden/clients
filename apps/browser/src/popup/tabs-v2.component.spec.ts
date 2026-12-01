import { NO_ERRORS_SCHEMA, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { NavigationEnd, Router } from "@angular/router";
import { BehaviorSubject, Observable, of, Subject } from "rxjs";

import { NudgesService } from "@bitwarden/angular/vault";
import { HealthActive, HealthInactive } from "@bitwarden/assets/svg";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { BottomNavigationButton } from "@bitwarden/components";
import { SendPolicyService } from "@bitwarden/send-ui";
import { VAULT_BASE_ROUTE } from "@bitwarden/vault";

import {
  PremiumTrialBerry,
  PremiumTrialBerryService,
} from "../billing/popup/premium-trial/premium-trial-berry.service";
import { HealthAccessService } from "../dirt/health/popup/services/health-access.service";
import { VaultPopupListTableFiltersService } from "../vault/popup/services/vault-popup-list-table-filters.service";

import { TabsV2Component } from "./tabs-v2.component";

describe("TabsV2Component", () => {
  let trialBerries$: BehaviorSubject<ReadonlySet<PremiumTrialBerry>>;
  let healthNavButton$: BehaviorSubject<BottomNavigationButton | undefined>;
  let routerEvents$: Subject<unknown>;
  let clearForUrl: jest.Mock;
  let routerUrl: string;

  const healthButton = (showBerry: boolean): BottomNavigationButton => ({
    label: "health",
    page: "/tabs/health",
    icon: HealthInactive,
    iconActive: HealthActive,
    showBerry,
  });

  function create() {
    TestBed.configureTestingModule({
      declarations: [TabsV2Component],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
        {
          provide: AutofillSettingsServiceAbstraction,
          useValue: { showClipboardSettingUpdateNotification$: of(false) },
        },
        { provide: HealthAccessService, useValue: { healthNavButton$: () => healthNavButton$ } },
        { provide: NudgesService, useValue: { hasActiveBadges$: () => of(false) } },
        {
          provide: PremiumTrialBerryService,
          useValue: { visible$: () => trialBerries$, clearForUrl },
        },
        {
          provide: Router,
          useValue: {
            events: routerEvents$,
            get url() {
              return routerUrl;
            },
          },
        },
        { provide: SendPolicyService, useValue: { disableSend$: of(false) } },
        { provide: VAULT_BASE_ROUTE, useValue: "/tabs/vault" },
        {
          provide: VaultPopupListTableFiltersService,
          useValue: {
            cachedVaultScopeId: signal(null),
            cachedVaultScopeCollection: signal(null),
          },
        },
      ],
    });
    const component = TestBed.createComponent(TabsV2Component).componentInstance;
    const navButtons$ = (
      component as unknown as { navButtons$: Observable<BottomNavigationButton[]> }
    ).navButtons$;
    // The buttons are first emitted from placeholders, then again as each source reports.
    let latest: BottomNavigationButton[] = [];
    navButtons$.subscribe((buttons) => (latest = buttons));
    const button = async (page: string) => latest.find((b) => b.page === page);
    return { button };
  }

  beforeEach(() => {
    trialBerries$ = new BehaviorSubject<ReadonlySet<PremiumTrialBerry>>(new Set());
    healthNavButton$ = new BehaviorSubject<BottomNavigationButton | undefined>(healthButton(false));
    routerEvents$ = new Subject<unknown>();
    clearForUrl = jest.fn().mockResolvedValue(undefined);
    routerUrl = "/tabs/vault";
  });

  describe("reverse Premium trial dots", () => {
    it("leaves the tabs alone when no dot is due", async () => {
      const { button } = create();

      expect((await button("/tabs/send"))?.showBerry).toBeUndefined();
      expect(await button("/tabs/health")).toEqual(healthButton(false));
    });

    it("puts a teal dot on the Send tab when its dot is due", async () => {
      trialBerries$.next(new Set([PremiumTrialBerry.SendTab]));
      const { button } = create();

      expect(await button("/tabs/send")).toMatchObject({
        showBerry: true,
        berryVariant: "accentPrimary",
      });
      expect((await button("/tabs/health"))?.berryVariant).toBeUndefined();
    });

    it("puts a teal dot on the Health tab when its dot is due", async () => {
      trialBerries$.next(new Set([PremiumTrialBerry.HealthTab]));
      const { button } = create();

      expect(await button("/tabs/health")).toMatchObject({
        showBerry: true,
        berryVariant: "accentPrimary",
      });
    });

    it("turns Health's own red dot teal when the trial's dot is due too", async () => {
      healthNavButton$.next(healthButton(true));
      trialBerries$.next(new Set([PremiumTrialBerry.HealthTab]));
      const { button } = create();

      expect(await button("/tabs/health")).toMatchObject({
        showBerry: true,
        berryVariant: "accentPrimary",
      });
    });

    it("keeps Health's own red dot when the trial has none due", async () => {
      healthNavButton$.next(healthButton(true));
      const { button } = create();

      expect(await button("/tabs/health")).toEqual(healthButton(true));
    });

    it("has no Health tab to put a dot on when the user cannot open Health", async () => {
      healthNavButton$.next(undefined);
      trialBerries$.next(new Set([PremiumTrialBerry.HealthTab]));
      const { button } = create();

      expect(await button("/tabs/health")).toBeUndefined();
    });

    it("tells the trial which tab the popup opened on", () => {
      routerUrl = "/tabs/send";

      create();

      expect(clearForUrl).toHaveBeenCalledWith("user-1", "/tabs/send");
    });

    it("tells the trial each tab the user moves to", async () => {
      create();

      routerEvents$.next(new NavigationEnd(1, "/tabs/health", "/tabs/health"));
      // Each visit is recorded in turn, after the one before it has been written.
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(clearForUrl).toHaveBeenLastCalledWith("user-1", "/tabs/health");
    });
  });
});
