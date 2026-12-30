import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ClearClipboardDelay } from "@bitwarden/common/autofill/constants";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { settingElementId } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";

import { ClipboardSettingsSectionComponent } from "./clipboard-settings-section.component";
import { VAULT_SETTINGS_SECTIONS } from "./vault-settings.sections";

const section = VAULT_SETTINGS_SECTIONS.find(
  (s) => s.component === ClipboardSettingsSectionComponent,
)!;

describe("ClipboardSettingsSectionComponent", () => {
  const userId = Utils.newGuid() as UserId;
  let component: ClipboardSettingsSectionComponent;
  let fixture: ComponentFixture<ClipboardSettingsSectionComponent>;

  let autofillSettingsServiceAbstraction: MockProxy<AutofillSettingsServiceAbstraction>;
  let desktopSettingsService: MockProxy<DesktopSettingsService>;

  beforeEach(async () => {
    autofillSettingsServiceAbstraction = mock<AutofillSettingsServiceAbstraction>();
    desktopSettingsService = mock<DesktopSettingsService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    autofillSettingsServiceAbstraction.clearClipboardDelay$ = of(ClearClipboardDelay.Never);
    desktopSettingsService.minimizeOnCopy$ = of(false);
    autofillSettingsServiceAbstraction.setClearClipboardDelay.mockResolvedValue();
    desktopSettingsService.setMinimizeOnCopy.mockResolvedValue();

    await TestBed.configureTestingModule({
      imports: [ClipboardSettingsSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_STATE_PAGES, useValue: [{ id: "vault", sections: [section] }] },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        {
          provide: AutofillSettingsServiceAbstraction,
          useValue: autofillSettingsServiceAbstraction,
        },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ClipboardSettingsSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it("renders every setting its section declares", () => {
    expect(Object.keys(section.settings).length).toBeGreaterThan(0);
    for (const setting of Object.values(section.settings)) {
      expect(
        fixture.nativeElement.querySelector(`#${settingElementId(setting.id)}`),
      ).not.toBeNull();
    }
  });

  describe("clearClipboard valueChanges", () => {
    it("saves the new clear clipboard value when changed", () => {
      component["form"].controls.clearClipboard.setValue(ClearClipboardDelay.ThirtySeconds);

      expect(autofillSettingsServiceAbstraction.setClearClipboardDelay).toHaveBeenLastCalledWith(
        ClearClipboardDelay.ThirtySeconds,
      );
    });

    it("does not save an empty value", () => {
      component["form"].controls.clearClipboard.setValue(null);

      expect(autofillSettingsServiceAbstraction.setClearClipboardDelay).not.toHaveBeenCalled();
    });
  });

  it("saves minimize on copy for the active user when changed", async () => {
    component["form"].controls.minimizeOnCopyToClipboard.setValue(true);
    await fixture.whenStable();

    expect(desktopSettingsService.setMinimizeOnCopy).toHaveBeenCalledWith(true, userId);
  });
});
