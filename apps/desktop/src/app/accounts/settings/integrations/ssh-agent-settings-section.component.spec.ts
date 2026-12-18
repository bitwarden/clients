import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { SshAgentPromptType } from "../../../../autofill/models/ssh-agent-setting";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { settingElementId } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";

import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations-settings.sections";
import { SshAgentSettingsSectionComponent } from "./ssh-agent-settings-section.component";

const section = INTEGRATIONS_SETTINGS_SECTIONS.find(
  (s) => s.component === SshAgentSettingsSectionComponent,
)!;

describe("SshAgentSettingsSectionComponent", () => {
  let component: SshAgentSettingsSectionComponent;
  let fixture: ComponentFixture<SshAgentSettingsSectionComponent>;

  let desktopSettingsService: MockProxy<DesktopSettingsService>;
  let sshAgentEnabled$: BehaviorSubject<boolean>;

  beforeEach(async () => {
    desktopSettingsService = mock<DesktopSettingsService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    sshAgentEnabled$ = new BehaviorSubject(false);
    desktopSettingsService.sshAgentEnabled$ = sshAgentEnabled$;
    desktopSettingsService.sshAgentPromptBehavior$ = of(SshAgentPromptType.Always);
    desktopSettingsService.setSshAgentPromptBehavior.mockResolvedValue();
    desktopSettingsService.setSshAgentEnabled.mockResolvedValue();

    await TestBed.configureTestingModule({
      imports: [SshAgentSettingsSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_STATE_PAGES, useValue: [{ id: "integrations", sections: [section] }] },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();
  });

  afterEach(() => fixture?.destroy());

  /** Creates the component after the stored settings are mocked, and waits for it to read them. */
  async function render() {
    fixture = TestBed.createComponent(SshAgentSettingsSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const shown = (id: string): boolean => {
    const setting = fixture.nativeElement.querySelector(`#${settingElementId(id)}`);
    return setting != null && !setting.classList.contains("tw-hidden");
  };

  it("renders every setting its section declares", async () => {
    await render();

    expect(Object.keys(section.settings).length).toBeGreaterThan(0);
    for (const setting of Object.values(section.settings)) {
      expect(
        fixture.nativeElement.querySelector(`#${settingElementId(setting.id)}`),
      ).not.toBeNull();
    }
  });

  describe("prompt behavior", () => {
    it("saves the new value when changed", async () => {
      await render();

      component["form"].controls.sshAgentPromptBehavior.setValue(SshAgentPromptType.Never);

      expect(desktopSettingsService.setSshAgentPromptBehavior).toHaveBeenLastCalledWith(
        SshAgentPromptType.Never,
      );
    });

    it("loads the stored value", async () => {
      desktopSettingsService.sshAgentPromptBehavior$ = of(SshAgentPromptType.RememberUntilLock);

      await render();

      expect(component["form"].value.sshAgentPromptBehavior).toBe(
        SshAgentPromptType.RememberUntilLock,
      );
      expect(desktopSettingsService.setSshAgentPromptBehavior).not.toHaveBeenCalled();
    });

    it("is shown only while the stored setting has the ssh agent on", async () => {
      await render();
      expect(shown("sshAgentPromptBehavior")).toBe(false);

      sshAgentEnabled$.next(true);
      fixture.detectChanges();

      expect(shown("sshAgentPromptBehavior")).toBe(true);
    });
  });

  describe("ssh agent switch", () => {
    it("follows the stored setting when it changes elsewhere, without saving it", async () => {
      await render();
      expect(component["form"].value.enableSshAgent).toBe(false);

      sshAgentEnabled$.next(true);

      expect(component["form"].value.enableSshAgent).toBe(true);
      expect(desktopSettingsService.setSshAgentEnabled).not.toHaveBeenCalled();
    });

    it("saves the ssh agent switch when changed", async () => {
      await render();

      component["form"].controls.enableSshAgent.setValue(true);

      expect(desktopSettingsService.setSshAgentEnabled).toHaveBeenCalledWith(true);
    });
  });
});
