import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { RouterModule } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { SideNavService } from "@bitwarden/components";
import { GlobalStateProvider } from "@bitwarden/state";

import { SettingsNavComponent } from "./settings-nav.component";
import { SETTINGS_PAGES } from "./settings-pages";

describe("SettingsNavComponent", () => {
  let fixture: ComponentFixture<SettingsNavComponent>;
  let configService: ReturnType<typeof mock<ConfigService>>;
  const settingsPagesFlag$ = new BehaviorSubject<boolean>(false);

  const settingsGroup = () => fixture.debugElement.query(By.css("bit-nav-group"));

  beforeEach(async () => {
    settingsPagesFlag$.next(false);
    configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(settingsPagesFlag$);

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [SettingsNavComponent, RouterModule.forRoot([])],
      providers: [
        { provide: ConfigService, useValue: configService },
        { provide: I18nService, useValue: i18nService },
        { provide: GlobalStateProvider, useValue: new FakeGlobalStateProvider() },
      ],
    }).compileComponents();

    // Nav items only render their text when the side nav is open.
    const sideNavService = TestBed.inject(SideNavService);
    sideNavService.userCollapsePreference.set("open");
    sideNavService.open.set(true);

    fixture = TestBed.createComponent(SettingsNavComponent);
    fixture.detectChanges();
  });

  it("reads the settings pages flag", () => {
    expect(configService.getFeatureFlag$).toHaveBeenCalledWith(
      FeatureFlag.PM47260_DesktopSettingsPages,
    );
  });

  it("renders nothing when the flag is off", () => {
    expect(settingsGroup()).toBeNull();
  });

  describe("when the flag is on", () => {
    beforeEach(() => {
      settingsPagesFlag$.next(true);
      fixture.detectChanges();
    });

    it("ties the group to the settings route", () => {
      expect(settingsGroup().componentInstance.route()).toBe("settings");
    });

    it("lists one child item per settings page, linking to its route", () => {
      settingsGroup().componentInstance.open.set(true);
      fixture.detectChanges();

      const children = Array.from(
        settingsGroup().nativeElement.querySelectorAll("[role='group'] bit-nav-item a"),
      ) as HTMLAnchorElement[];

      expect(children.map((a) => a.textContent?.trim())).toEqual(
        SETTINGS_PAGES.map((page) => page.labelKey),
      );
      expect(children.map((a) => a.getAttribute("href"))).toEqual(
        SETTINGS_PAGES.map((page) => `/settings/${page.id}`),
      );
    });
  });
});
