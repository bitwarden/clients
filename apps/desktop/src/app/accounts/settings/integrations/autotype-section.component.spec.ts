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
import { settingElementId } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";

import { AutotypeSectionComponent } from "./autotype-section.component";
import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations-settings.sections";

const section = INTEGRATIONS_SETTINGS_SECTIONS.find(
  (s) => s.component === AutotypeSectionComponent,
)!;

describe("AutotypeSectionComponent", () => {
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
    desktopAutotypeMvpService.setAutotypeEnabledState.mockResolvedValue();
    desktopAutotypeService.autotypeEnabledUserSetting$ = of(false);
    desktopAutotypeService.setAutotypeEnabledState.mockResolvedValue();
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
        { provide: SETTINGS_STATE_PAGES, useValue: [{ id: "integrations", sections: [section] }] },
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
      control: "autotype",
      editShortcut: "editAutotypeShortcut",
    },
    {
      variant: "GA",
      service: () => desktopAutotypeService,
      otherService: () => desktopAutotypeMvpService,
      shortcut: "autotypeGaShortcut",
      control: "autotypeGa",
      editShortcut: "editAutotypeGaShortcut",
    },
  ] as const)("$variant setting", ({ service, otherService, shortcut, control, editShortcut }) => {
    function mockShortcutDialogResult(result: string[] | undefined) {
      const dialogRef: Partial<DialogRef<string[]>> = { closed: of(result) };
      dialogService.open.mockReturnValue(dialogRef as DialogRef<string[]>);
    }

    beforeEach(() => {
      billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(true));
      return render();
    });

    it("saves the switch through its own service", async () => {
      component["form"].controls[control].setValue(true);
      await fixture.whenStable();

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
  });

  it("renders every setting its section declares", async () => {
    await render();

    expect(Object.keys(section.settings).length).toBeGreaterThan(0);
    for (const setting of Object.values(section.settings)) {
      expect(
        fixture.nativeElement.querySelector(`#${settingElementId(setting.id)}`),
      ).not.toBeNull();
    }
  });

  it.each([
    { flag: "MVP", flag$: () => mvpFlag$, shown: "autotype", hidden: "autotypeGa" },
    { flag: "GA", flag$: () => gaFlag$, shown: "autotypeGa", hidden: "autotype" },
  ])("shows only the $shown setting with the $flag flag", async ({ flag$, shown, hidden }) => {
    flag$().next(true);
    await render();

    const classes = (id: string) =>
      fixture.nativeElement.querySelector(`#${settingElementId(id)}`).classList;
    expect(classes(shown)).not.toContain("tw-hidden");
    expect(classes(hidden)).toContain("tw-hidden");
  });
});
