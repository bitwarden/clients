import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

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
import { DialogRef, DialogService } from "@bitwarden/components";

import { DesktopAutotypeMvpService } from "../../../../autofill/services/desktop-autotype-mvp.service";
import { DesktopAutotypeService } from "../../../../autofill/services/desktop-autotype.service";
import { settingsRowId } from "../definitions/setting-definition";
import {
  SETTINGS_SEARCH_SECTIONS,
  SettingsStateService,
} from "../definitions/settings-state.service";

import { AutotypeSectionComponent } from "./autotype-section.component";
import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations-settings.sections";

describe("AutotypeSectionComponent", () => {
  let component: AutotypeSectionComponent;
  let fixture: ComponentFixture<AutotypeSectionComponent>;

  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let configService: MockProxy<ConfigService>;
  let desktopAutotypeMvpService: MockProxy<DesktopAutotypeMvpService>;
  let desktopAutotypeService: MockProxy<DesktopAutotypeService>;
  let dialogService: MockProxy<DialogService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;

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
    billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    configService = mock<ConfigService>();
    desktopAutotypeMvpService = mock<DesktopAutotypeMvpService>();
    desktopAutotypeService = mock<DesktopAutotypeService>();
    dialogService = mock<DialogService>();
    platformUtilsService = mock<PlatformUtilsService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopAutotypeMvpService.autotypeEnabledUserSetting$ = of(false);
    // Stored shortcuts that saving updates, like the services' state.
    const mvpShortcut = new BehaviorSubject(["Control", "Alt", "B"]);
    desktopAutotypeMvpService.autotypeKeyboardShortcut$ = mvpShortcut;
    desktopAutotypeMvpService.setAutotypeKeyboardShortcutState.mockImplementation(async (keys) =>
      mvpShortcut.next(keys),
    );
    desktopAutotypeService.autotypeEnabledUserSetting$ = of(false);
    const gaShortcut = new BehaviorSubject(["Control", "Alt", "G"]);
    desktopAutotypeService.autotypeKeyboardShortcut$ = gaShortcut;
    desktopAutotypeService.setAutotypeKeyboardShortcutState.mockImplementation(async (keys) =>
      gaShortcut.next(keys),
    );
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));
    configService.getFeatureFlag$.mockReturnValue(of(false));

    await TestBed.configureTestingModule({
      imports: [AutotypeSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_SEARCH_SECTIONS, useValue: [] },
        { provide: AccountService, useValue: mockAccountServiceWith(Utils.newGuid() as UserId) },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: ConfigService, useValue: configService },
        { provide: DesktopAutotypeMvpService, useValue: desktopAutotypeMvpService },
        { provide: DesktopAutotypeService, useValue: desktopAutotypeService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
      ],
    }).compileComponents();
  });

  /** Creates the component on a device, and renders it after `ngOnInit` has loaded the settings. */
  async function render(deviceType: DeviceType) {
    platformUtilsService.getDevice.mockReturnValue(deviceType);
    fixture = TestBed.createComponent(AutotypeSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it.each([
    [DeviceType.WindowsDesktop, true, true],
    [DeviceType.WindowsDesktop, false, false],
    [DeviceType.MacOsDesktop, true, false],
  ])(
    "on device type %s with premium %s, enables the autotype switches: %s",
    async (deviceType, premium, enabled) => {
      billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(premium));

      await render(deviceType);

      expect(component["form"].controls.enableAutotype.enabled).toBe(enabled);
      expect(component["form"].controls.enableAutotypeGa.enabled).toBe(enabled);
    },
  );

  describe.each([
    {
      variant: "MVP",
      service: () => desktopAutotypeMvpService,
      otherService: () => desktopAutotypeService,
      enabledControl: "enableAutotype",
      shortcut: "autotypeShortcut",
      saveEnabled: "saveEnableAutotype",
      editShortcut: "saveAutotypeShortcut",
    },
    {
      variant: "GA",
      service: () => desktopAutotypeService,
      otherService: () => desktopAutotypeMvpService,
      enabledControl: "enableAutotypeGa",
      shortcut: "autotypeGaShortcut",
      saveEnabled: "saveEnableAutotypeGa",
      editShortcut: "saveAutotypeGaShortcut",
    },
  ] as const)(
    "$variant setting",
    ({ service, otherService, enabledControl, shortcut, saveEnabled, editShortcut }) => {
      function mockShortcutDialogResult(result: string[] | undefined) {
        const dialogRef: Partial<DialogRef<string[]>> = { closed: of(result) };
        dialogService.open.mockReturnValue(dialogRef as DialogRef<string[]>);
      }

      beforeEach(() => render(DeviceType.WindowsDesktop));

      it("saves the switch through its own service", async () => {
        component["form"].controls[enabledControl].enable();
        component["form"].controls[enabledControl].setValue(true);

        await component[saveEnabled]();

        expect(service().setAutotypeEnabledState).toHaveBeenCalledWith(true);
        expect(otherService().setAutotypeEnabledState).not.toHaveBeenCalled();
      });

      it("pauses autotype while the shortcut is edited, then saves and shows the new shortcut", async () => {
        mockShortcutDialogResult(["Control", "Alt", "K"]);

        await component[editShortcut]();

        expect(service().setAutotypeEnabledState.mock.calls).toEqual([[false], [true]]);
        expect(service().setAutotypeKeyboardShortcutState).toHaveBeenCalledWith([
          "Control",
          "Alt",
          "K",
        ]);
        expect(component[shortcut]()).toBe("Ctrl + Alt + K");
      });

      it("resumes autotype and keeps the shortcut when the edit is cancelled", async () => {
        const before = component[shortcut]();
        mockShortcutDialogResult(undefined);

        await component[editShortcut]();

        expect(service().setAutotypeEnabledState).toHaveBeenLastCalledWith(true);
        expect(service().setAutotypeKeyboardShortcutState).not.toHaveBeenCalled();
        expect(component[shortcut]()).toBe(before);
      });
    },
  );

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
