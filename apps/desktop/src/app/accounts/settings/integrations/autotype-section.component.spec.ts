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
import { collectSettingsSearch } from "../search/settings-search.registry";

import { AutotypeSectionComponent } from "./autotype-section.component";
import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations-settings.sections";

describe("AutotypeSectionComponent", () => {
  const section = INTEGRATIONS_SETTINGS_SECTIONS.find(
    (s) => s.component === AutotypeSectionComponent,
  )!;

  let component: AutotypeSectionComponent;
  let fixture: ComponentFixture<AutotypeSectionComponent>;

  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let configService: MockProxy<ConfigService>;
  let desktopAutotypeMvpService: MockProxy<DesktopAutotypeMvpService>;
  let desktopAutotypeService: MockProxy<DesktopAutotypeService>;
  let dialogService: MockProxy<DialogService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let mvpFlag$: BehaviorSubject<boolean>;
  let gaFlag$: BehaviorSubject<boolean>;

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
    mvpFlag$ = new BehaviorSubject(false);
    gaFlag$ = new BehaviorSubject(false);
    configService.getFeatureFlag$.mockImplementation((flag) => {
      if (flag === FeatureFlag.WindowsDesktopAutotype) {
        return mvpFlag$;
      }
      if (flag === FeatureFlag.WindowsDesktopAutotypeGA) {
        return gaFlag$;
      }
      return of(false);
    });
    platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);

    await TestBed.configureTestingModule({
      imports: [AutotypeSectionComponent],
      providers: [
        SettingsStateService,
        {
          provide: SETTINGS_SEARCH_SECTIONS,
          useValue: collectSettingsSearch([{ id: "integrations", sections: [section] }]),
        },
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

  /** Creates the component, and renders it after `ngOnInit` has loaded the settings. */
  async function render() {
    fixture = TestBed.createComponent(AutotypeSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it.each([true, false])("enables the autotype switches only with premium: %s", async (premium) => {
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(premium));

    await render();

    expect(component["form"].controls.autotype.enabled).toBe(premium);
    expect(component["form"].controls.autotypeGa.enabled).toBe(premium);
  });

  describe.each([
    {
      variant: "MVP",
      service: () => desktopAutotypeMvpService,
      otherService: () => desktopAutotypeService,
      shortcut: "autotypeShortcut",
      saveEnabled: "saveEnableAutotype",
      editShortcut: "editAutotypeShortcut",
    },
    {
      variant: "GA",
      service: () => desktopAutotypeService,
      otherService: () => desktopAutotypeMvpService,
      shortcut: "autotypeGaShortcut",
      saveEnabled: "saveEnableAutotypeGa",
      editShortcut: "editAutotypeGaShortcut",
    },
  ] as const)(
    "$variant setting",
    ({ service, otherService, shortcut, saveEnabled, editShortcut }) => {
      function mockShortcutDialogResult(result: string[] | undefined) {
        const dialogRef: Partial<DialogRef<string[]>> = { closed: of(result) };
        dialogService.open.mockReturnValue(dialogRef as DialogRef<string[]>);
      }

      beforeEach(() => render());

      it("saves the switch through its own service", async () => {
        await component[saveEnabled](true);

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
    const renderedRowIds = new Set<string>();
    const collectRowIds = () =>
      fixture.nativeElement
        .querySelectorAll("[id^='settings-row-']")
        .forEach((row: HTMLElement) => renderedRowIds.add(row.id));
    // The MVP and GA settings are never shown together.
    mvpFlag$.next(true);
    await render();
    collectRowIds();
    mvpFlag$.next(false);
    gaFlag$.next(true);
    fixture.detectChanges();
    collectRowIds();

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(renderedRowIds).toContain(settingsRowId(setting.id));
    }
  });
});
