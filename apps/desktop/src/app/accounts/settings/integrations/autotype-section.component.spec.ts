import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { DeviceType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";

import { DesktopAutotypeMvpService } from "../../../../autofill/services/desktop-autotype-mvp.service";
import { DesktopAutotypeService } from "../../../../autofill/services/desktop-autotype.service";
import { settingsRowId } from "../definitions/setting-definition";

import { AutotypeSectionComponent } from "./autotype-section.component";
import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations-settings.sections";

describe("AutotypeSectionComponent", () => {
  let component: AutotypeSectionComponent;
  let fixture: ComponentFixture<AutotypeSectionComponent>;

  let configService: MockProxy<ConfigService>;
  let desktopAutotypeMvpService: MockProxy<DesktopAutotypeMvpService>;
  let desktopAutotypeService: MockProxy<DesktopAutotypeService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  /** The component reads the device and flags in field initializers, so set them first. */
  function createComponent(deviceType?: DeviceType) {
    platformUtilsService.getDevice.mockReturnValue(deviceType as DeviceType);
    fixture = TestBed.createComponent(AutotypeSectionComponent);
    component = fixture.componentInstance;
  }

  function mockAutotypeFlags(mvpEnabled: boolean, gaEnabled: boolean) {
    configService.getFeatureFlag$.mockImplementation((flag) => {
      if (flag === FeatureFlag.WindowsDesktopAutotypeGA) {
        return of(gaEnabled);
      }
      if (flag === FeatureFlag.WindowsDesktopAutotype) {
        return of(mvpEnabled);
      }
      return of(false);
    });
  }

  beforeEach(async () => {
    configService = mock<ConfigService>();
    desktopAutotypeMvpService = mock<DesktopAutotypeMvpService>();
    desktopAutotypeService = mock<DesktopAutotypeService>();
    platformUtilsService = mock<PlatformUtilsService>();
    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopAutotypeMvpService.autotypeEnabledUserSetting$ = of(false);
    desktopAutotypeMvpService.autotypeKeyboardShortcut$ = of(["Control", "Alt", "B"]);
    desktopAutotypeService.autotypeEnabledUserSetting$ = of(false);
    desktopAutotypeService.autotypeKeyboardShortcut$ = of(["Control", "Alt", "G"]);
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));
    configService.getFeatureFlag$.mockReturnValue(of(false));

    await TestBed.configureTestingModule({
      imports: [AutotypeSectionComponent],
      providers: [
        { provide: AccountService, useValue: mockAccountServiceWith(Utils.newGuid() as UserId) },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: ConfigService, useValue: configService },
        { provide: DesktopAutotypeMvpService, useValue: desktopAutotypeMvpService },
        { provide: DesktopAutotypeService, useValue: desktopAutotypeService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
      ],
    }).compileComponents();
  });

  /** Creates the component and renders it after `ngOnInit` has loaded the stored settings. */
  async function render(deviceType: DeviceType) {
    createComponent(deviceType);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const enableAutotypeInput = () =>
    fixture.debugElement.query(By.css("app-settings-switch-row[formControlName='enableAutotype']"));
  const enableAutotypeGaInput = () =>
    fixture.debugElement.query(
      By.css("app-settings-switch-row[formControlName='enableAutotypeGa']"),
    );

  describe("desktop autotype", () => {
    it("autotype should be hidden on mac os", async () => {
      mockAutotypeFlags(true, false);
      await render(DeviceType.MacOsDesktop);

      expect(enableAutotypeInput()).toBeNull();
      expect((component as any).showEnableAutotype()).toBe(false);
      expect(enableAutotypeGaInput()).toBeNull();
      expect((component as any).showEnableAutotypeGa()).toBe(false);
    });

    describe("flag-driven visibility on windows", () => {
      async function renderWithFlags(mvpEnabled: boolean, gaEnabled: boolean) {
        mockAutotypeFlags(mvpEnabled, gaEnabled);
        await render(DeviceType.WindowsDesktop);
      }

      it("shows the enable autotype control when the MVP flag is enabled", async () => {
        await renderWithFlags(true, false);

        expect((component as any).showEnableAutotype()).toBe(true);
        expect(enableAutotypeInput()).not.toBeNull();
      });

      it("hides the enable autotype control when the feature flag is disabled", async () => {
        await renderWithFlags(false, false);

        expect((component as any).showEnableAutotype()).toBe(false);
        expect(enableAutotypeInput()).toBeNull();
      });

      it("hides the enable autotype control when only the GA flag is enabled", async () => {
        await renderWithFlags(false, true);

        expect((component as any).showEnableAutotype()).toBe(false);
      });

      it("hides the enable autotype control when both the MVP and GA flags are enabled", async () => {
        await renderWithFlags(true, true);

        expect((component as any).showEnableAutotype()).toBe(false);
      });

      it("shows the enable autotype GA control when the GA flag is enabled", async () => {
        await renderWithFlags(false, true);

        expect((component as any).showEnableAutotypeGa()).toBe(true);
        expect(enableAutotypeGaInput()).not.toBeNull();
      });

      it("hides the enable autotype GA control when the feature flag is disabled", async () => {
        await renderWithFlags(false, false);

        expect((component as any).showEnableAutotypeGa()).toBe(false);
        expect(enableAutotypeGaInput()).toBeNull();
      });

      it("hides the enable autotype GA control when only the MVP flag is enabled", async () => {
        await renderWithFlags(true, false);

        expect((component as any).showEnableAutotypeGa()).toBe(false);
      });

      it("hides the enable autotype GA control when both the MVP and GA flags are enabled", async () => {
        await renderWithFlags(true, true);

        expect((component as any).showEnableAutotypeGa()).toBe(false);
      });
    });

    describe("saveEnableAutotypeGa", () => {
      it("saves the enable autotype GA setting through the GA service", async () => {
        createComponent();
        await component.ngOnInit();
        (component as any).form.controls.enableAutotypeGa.enable();
        (component as any).form.controls.enableAutotypeGa.setValue(true);

        await (component as any).saveEnableAutotypeGa();

        expect(desktopAutotypeService.setAutotypeEnabledState).toHaveBeenCalledWith(true);
        expect(desktopAutotypeMvpService.setAutotypeEnabledState).not.toHaveBeenCalled();
      });
    });
  });

  it("renders a row for every setting its section declares", async () => {
    const section = INTEGRATIONS_SETTINGS_SECTIONS.find(
      (s) => s.component === AutotypeSectionComponent,
    )!;
    const renderedRowIds = new Set<string>();
    // The MVP and GA settings are never shown together.
    for (const [mvpEnabled, gaEnabled] of [
      [true, false],
      [false, true],
    ]) {
      mockAutotypeFlags(mvpEnabled, gaEnabled);
      await render(DeviceType.WindowsDesktop);
      fixture.nativeElement
        .querySelectorAll("[id^='settings-row-']")
        .forEach((row: HTMLElement) => renderedRowIds.add(row.id));
      fixture.destroy();
    }

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(renderedRowIds).toContain(settingsRowId(setting.id));
    }
  });
});
