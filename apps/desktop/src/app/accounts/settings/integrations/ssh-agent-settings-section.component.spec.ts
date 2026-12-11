import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { SshAgentPromptType } from "../../../../autofill/models/ssh-agent-setting";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { settingsRowId } from "../definitions/setting-definition";

import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations-settings.sections";
import { SshAgentSettingsSectionComponent } from "./ssh-agent-settings-section.component";

describe("SshAgentSettingsSectionComponent", () => {
  let component: SshAgentSettingsSectionComponent;
  let fixture: ComponentFixture<SshAgentSettingsSectionComponent>;

  let desktopSettingsService: MockProxy<DesktopSettingsService>;

  beforeEach(async () => {
    desktopSettingsService = mock<DesktopSettingsService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopSettingsService.sshAgentEnabled$ = of(false);
    desktopSettingsService.sshAgentPromptBehavior$ = of(SshAgentPromptType.Always);
    desktopSettingsService.setSshAgentEnabled.mockResolvedValue(undefined);
    desktopSettingsService.setSshAgentPromptBehavior.mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [SshAgentSettingsSectionComponent],
      providers: [
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SshAgentSettingsSectionComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => fixture.destroy());

  describe("sshAgentPromptBehavior valueChanges", () => {
    it("saves the new ssh agent prompt behavior value when changed", async () => {
      await component.ngOnInit();

      component["form"].controls.sshAgentPromptBehavior.setValue(SshAgentPromptType.Never);

      expect(desktopSettingsService.setSshAgentPromptBehavior).toHaveBeenLastCalledWith(
        SshAgentPromptType.Never,
      );
    });

    it("shows the stored prompt behavior and offers every behavior", async () => {
      desktopSettingsService.sshAgentPromptBehavior$ = of(SshAgentPromptType.RememberUntilLock);

      await component.ngOnInit();

      expect(component["form"].value.sshAgentPromptBehavior).toBe(
        SshAgentPromptType.RememberUntilLock,
      );
      expect(component["sshAgentPromptBehaviorOptions"].map((option) => option.value)).toEqual([
        SshAgentPromptType.Always,
        SshAgentPromptType.Never,
        SshAgentPromptType.RememberUntilLock,
      ]);
    });
  });

  describe("ssh agent switch", () => {
    it("follows the stored setting when it changes elsewhere", async () => {
      const enabled$ = new BehaviorSubject(false);
      desktopSettingsService.sshAgentEnabled$ = enabled$;
      await component.ngOnInit();
      expect(component["form"].value.enableSshAgent).toBe(false);

      enabled$.next(true);

      expect(component["form"].value.enableSshAgent).toBe(true);
    });

    it("does not save again when the setting it just saved comes back", async () => {
      const enabled$ = new BehaviorSubject(false);
      desktopSettingsService.sshAgentEnabled$ = enabled$;
      await component.ngOnInit();
      desktopSettingsService.setSshAgentEnabled.mockClear();

      component["form"].controls.enableSshAgent.setValue(true);
      await component["saveSshAgent"]();
      enabled$.next(true);

      expect(desktopSettingsService.setSshAgentEnabled).toHaveBeenCalledTimes(1);
      expect(desktopSettingsService.setSshAgentEnabled).toHaveBeenCalledWith(true);
    });
  });

  it("shows the prompt behavior row only while the ssh agent is enabled", async () => {
    const enabled$ = new BehaviorSubject(false);
    desktopSettingsService.sshAgentEnabled$ = enabled$;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const promptBehaviorRow = () =>
      fixture.nativeElement.querySelector(`#${settingsRowId("sshAgentPromptBehavior")}`);
    expect(promptBehaviorRow()).toBeNull();

    enabled$.next(true);
    fixture.detectChanges();

    expect(promptBehaviorRow()).not.toBeNull();
  });

  it("renders a row for every setting its section declares", async () => {
    const section = INTEGRATIONS_SETTINGS_SECTIONS.find(
      (s) => s.component === SshAgentSettingsSectionComponent,
    )!;
    desktopSettingsService.sshAgentEnabled$ = of(true);

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(fixture.nativeElement.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });
});
