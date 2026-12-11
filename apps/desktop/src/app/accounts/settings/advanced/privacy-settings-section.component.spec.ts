import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DialogRef, DialogService } from "@bitwarden/components";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { settingsRowId } from "../definitions/setting-definition";

import { ADVANCED_SETTINGS_SECTIONS } from "./advanced-settings.sections";
import { PrivacySettingsSectionComponent } from "./privacy-settings-section.component";

describe("PrivacySettingsSectionComponent", () => {
  let component: PrivacySettingsSectionComponent;
  let fixture: ComponentFixture<PrivacySettingsSectionComponent>;

  let desktopSettingsService: MockProxy<DesktopSettingsService>;
  let dialogService: MockProxy<DialogService>;

  const allowScreenshotsRow = (): HTMLElement | null =>
    fixture.nativeElement.querySelector("#settings-row-allowScreenshots");

  beforeEach(async () => {
    desktopSettingsService = mock<DesktopSettingsService>();
    dialogService = mock<DialogService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopSettingsService.preventScreenshots$ = of(false);

    await TestBed.configureTestingModule({
      imports: [PrivacySettingsSectionComponent],
      providers: [
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PrivacySettingsSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it("renders a row for every setting its section declares", () => {
    const section = ADVANCED_SETTINGS_SECTIONS.find(
      (s) => s.component === PrivacySettingsSectionComponent,
    )!;

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(fixture.nativeElement.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });

  it("shows the inverse of the stored prevent screenshots setting", () => {
    expect(component["form"].controls.allowScreenshots.value).toBe(true);
    const input: HTMLInputElement = allowScreenshotsRow()!.querySelector("input[role='switch']")!;
    expect(input.checked).toBe(true);
  });

  describe("savePreventScreenshots", () => {
    function mockDialogResult(result: boolean | undefined) {
      const dialogRef: Partial<DialogRef<boolean>> = { closed: of(result), close: jest.fn() };
      dialogService.openSimpleDialogRef.mockReturnValue(dialogRef as DialogRef<boolean>);
    }

    it("allows screenshots again when the confirmation dialog is not accepted", async () => {
      mockDialogResult(false);

      component["form"].controls.allowScreenshots.setValue(false);
      await component["savePreventScreenshots"]();

      expect(desktopSettingsService.setPreventScreenshots).toHaveBeenNthCalledWith(1, true);
      expect(desktopSettingsService.setPreventScreenshots).toHaveBeenLastCalledWith(false);
      expect(component["form"].controls.allowScreenshots.value).toBe(true);
      fixture.detectChanges();
      const input: HTMLInputElement = allowScreenshotsRow()!.querySelector("input[role='switch']")!;
      expect(input.checked).toBe(true);
    });

    it("keeps screenshots prevented when the confirmation dialog is accepted", async () => {
      mockDialogResult(true);

      component["form"].controls.allowScreenshots.setValue(false);
      await component["savePreventScreenshots"]();

      expect(desktopSettingsService.setPreventScreenshots).toHaveBeenCalledTimes(1);
      expect(desktopSettingsService.setPreventScreenshots).toHaveBeenCalledWith(true);
      expect(component["form"].controls.allowScreenshots.value).toBe(false);
    });

    it("saves without asking when screenshots are allowed", async () => {
      component["form"].controls.allowScreenshots.setValue(true);
      await component["savePreventScreenshots"]();

      expect(desktopSettingsService.setPreventScreenshots).toHaveBeenCalledWith(false);
      expect(dialogService.openSimpleDialogRef).not.toHaveBeenCalled();
    });
  });
});
