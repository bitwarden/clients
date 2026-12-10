import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { DeviceType } from "@bitwarden/common/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DialogRef, DialogService } from "@bitwarden/components";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";

import { AdvancedSettingsComponent } from "./advanced-settings.component";

describe("AdvancedSettingsComponent", () => {
  let component: AdvancedSettingsComponent;
  let fixture: ComponentFixture<AdvancedSettingsComponent>;

  let desktopSettingsService: MockProxy<DesktopSettingsService>;
  let dialogService: MockProxy<DialogService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  /** The component reads the device in a field initializer, so set it before creating the component. */
  async function createComponent(deviceType: DeviceType) {
    platformUtilsService.getDevice.mockReturnValue(deviceType);
    fixture = TestBed.createComponent(AdvancedSettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const allowScreenshotsRow = (): HTMLElement | null =>
    fixture.nativeElement.querySelector("#settings-row-allowScreenshots");

  beforeEach(async () => {
    desktopSettingsService = mock<DesktopSettingsService>();
    dialogService = mock<DialogService>();
    platformUtilsService = mock<PlatformUtilsService>();

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    desktopSettingsService.preventScreenshots$ = of(false);
    desktopSettingsService.hardwareAcceleration$ = of(true);

    await TestBed.configureTestingModule({
      imports: [AdvancedSettingsComponent],
      providers: [
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
      ],
    }).compileComponents();
  });

  it("hides the allow screenshots setting on Linux", async () => {
    await createComponent(DeviceType.LinuxDesktop);

    expect(allowScreenshotsRow()).toBeNull();
  });

  it.each([DeviceType.MacOsDesktop, DeviceType.WindowsDesktop])(
    "shows the allow screenshots setting on device type %s",
    async (deviceType) => {
      await createComponent(deviceType);

      expect(allowScreenshotsRow()).not.toBeNull();
    },
  );

  describe("savePreventScreenshots", () => {
    function mockDialogResult(result: boolean | undefined) {
      const dialogRef: Partial<DialogRef<boolean>> = { closed: of(result), close: jest.fn() };
      dialogService.openSimpleDialogRef.mockReturnValue(dialogRef as DialogRef<boolean>);
    }

    it("allows screenshots again when the confirmation dialog is not accepted", async () => {
      await createComponent(DeviceType.WindowsDesktop);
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
      await createComponent(DeviceType.WindowsDesktop);
      mockDialogResult(true);

      component["form"].controls.allowScreenshots.setValue(false);
      await component["savePreventScreenshots"]();

      expect(desktopSettingsService.setPreventScreenshots).toHaveBeenCalledTimes(1);
      expect(desktopSettingsService.setPreventScreenshots).toHaveBeenCalledWith(true);
      expect(component["form"].controls.allowScreenshots.value).toBe(false);
    });
  });
});
