import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, Subject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { DialogService } from "@bitwarden/components";

import { ConnectAgentDialogComponent } from "../../../../autofill/components/connect-agent-dialog/connect-agent-dialog.component";
import { AgentAccessPromptType } from "../../../../autofill/models/agent-access-setting";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { settingsRowId } from "../definitions/setting-definition";
import {
  SETTINGS_SEARCH_SECTIONS,
  SettingsStateService,
} from "../definitions/settings-state.service";

import {
  AGENT_ACCESS_SETTINGS,
  AgentAccessSettingsSectionComponent,
} from "./agent-access-settings-section.component";

describe("AgentAccessSettingsSectionComponent", () => {
  let logService: MockProxy<LogService>;
  let component: AgentAccessSettingsSectionComponent;
  let fixture: ComponentFixture<AgentAccessSettingsSectionComponent>;

  let desktopSettingsService: MockProxy<DesktopSettingsService>;
  let dialogService: MockProxy<DialogService>;

  const row = (id: string) => fixture.nativeElement.querySelector(`#${settingsRowId(id)}`);

  async function render() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    desktopSettingsService = mock<DesktopSettingsService>();
    dialogService = mock<DialogService>();
    const i18nService = mock<I18nService>();
    logService = mock<LogService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopSettingsService.agentAccessEnabled$ = of(false);
    desktopSettingsService.agentAccessPromptBehavior$ = of(AgentAccessPromptType.Always);
    desktopSettingsService.setAgentAccessEnabled.mockResolvedValue(undefined);
    desktopSettingsService.setAgentAccessPromptBehavior.mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [AgentAccessSettingsSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_SEARCH_SECTIONS, useValue: [] },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AgentAccessSettingsSectionComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => fixture.destroy());

  describe("prompt behavior", () => {
    it.each([AgentAccessPromptType.Always, AgentAccessPromptType.RememberUntilLock])(
      "saves %s when the user picks it",
      async (value) => {
        // Start from the other option so the change is a real one.
        desktopSettingsService.agentAccessPromptBehavior$ = of(
          value === AgentAccessPromptType.Always
            ? AgentAccessPromptType.RememberUntilLock
            : AgentAccessPromptType.Always,
        );
        await component.ngOnInit();

        component["form"].controls.agentAccessPromptBehavior.setValue(value);

        expect(desktopSettingsService.setAgentAccessPromptBehavior).toHaveBeenLastCalledWith(value);
      },
    );

    it("loads the stored behavior without saving it again", async () => {
      desktopSettingsService.agentAccessPromptBehavior$ = of(
        AgentAccessPromptType.RememberUntilLock,
      );

      await component.ngOnInit();

      expect(component["form"].value.agentAccessPromptBehavior).toBe(
        AgentAccessPromptType.RememberUntilLock,
      );
      expect(desktopSettingsService.setAgentAccessPromptBehavior).not.toHaveBeenCalled();
    });
  });

  describe("agent access switch", () => {
    it("follows the stored setting when it changes elsewhere", async () => {
      const enabled$ = new BehaviorSubject(false);
      desktopSettingsService.agentAccessEnabled$ = enabled$;
      await component.ngOnInit();
      expect(component["form"].value.enableAgentAccess).toBe(false);

      enabled$.next(true);

      expect(component["form"].value.enableAgentAccess).toBe(true);
    });

    it.each([true, false])("saves the switch set to %s", async (enabled) => {
      await component.ngOnInit();

      await component["saveEnabled"](enabled);

      expect(desktopSettingsService.setAgentAccessEnabled).toHaveBeenCalledWith(enabled);
    });

    it("logs a failed save of the switch instead of throwing", async () => {
      await component.ngOnInit();
      desktopSettingsService.setAgentAccessEnabled.mockRejectedValue(new Error("disk"));

      await expect(component["saveEnabled"](true)).resolves.toBeUndefined();

      expect(logService.error).toHaveBeenCalled();
    });

    it("keeps saving the prompt behavior after a write fails", async () => {
      await component.ngOnInit();
      desktopSettingsService.setAgentAccessPromptBehavior.mockRejectedValueOnce(new Error("disk"));

      component["form"].controls.agentAccessPromptBehavior.setValue(
        AgentAccessPromptType.RememberUntilLock,
      );
      await fixture.whenStable();
      component["form"].controls.agentAccessPromptBehavior.setValue(AgentAccessPromptType.Always);
      await fixture.whenStable();

      expect(desktopSettingsService.setAgentAccessPromptBehavior).toHaveBeenLastCalledWith(
        AgentAccessPromptType.Always,
      );
    });

    it("does not open the connect dialog when it is turned on", async () => {
      await component.ngOnInit();

      await component["saveEnabled"](true);

      expect(dialogService.open).not.toHaveBeenCalled();
    });
  });

  it("shows the dependent rows only while agent access is enabled", async () => {
    const enabled$ = new BehaviorSubject(false);
    desktopSettingsService.agentAccessEnabled$ = enabled$;
    await render();
    expect(row(AGENT_ACCESS_SETTINGS.enableAgentAccess.id)).not.toBeNull();
    expect(row(AGENT_ACCESS_SETTINGS.connectAgent.id)).toBeNull();
    expect(row(AGENT_ACCESS_SETTINGS.promptBehavior.id)).toBeNull();

    enabled$.next(true);
    fixture.detectChanges();

    expect(row(AGENT_ACCESS_SETTINGS.connectAgent.id)).not.toBeNull();
    expect(row(AGENT_ACCESS_SETTINGS.promptBehavior.id)).not.toBeNull();
  });

  it("keeps the controls disabled until the stored values load, then shows them", async () => {
    const enabled$ = new Subject<boolean>();
    const behavior$ = new Subject<AgentAccessPromptType>();
    desktopSettingsService.agentAccessEnabled$ = enabled$;
    desktopSettingsService.agentAccessPromptBehavior$ = behavior$;
    const input = () =>
      row(AGENT_ACCESS_SETTINGS.enableAgentAccess.id).querySelector("input") as HTMLInputElement;
    await render();

    expect(input().getAttribute("aria-disabled")).toBe("true");
    input().click();
    expect(desktopSettingsService.setAgentAccessEnabled).not.toHaveBeenCalled();

    enabled$.next(true);
    behavior$.next(AgentAccessPromptType.RememberUntilLock);
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(input().getAttribute("aria-disabled")).toBe("false");
    expect(input().checked).toBe(true);
    expect(row(AGENT_ACCESS_SETTINGS.promptBehavior.id)).not.toBeNull();
    expect(component["form"].getRawValue().agentAccessPromptBehavior).toBe(
      AgentAccessPromptType.RememberUntilLock,
    );
    expect(desktopSettingsService.setAgentAccessPromptBehavior).not.toHaveBeenCalled();
    expect(desktopSettingsService.setAgentAccessEnabled).not.toHaveBeenCalled();
  });

  it("opens the connect dialog from the Set up button", async () => {
    const open = jest.spyOn(ConnectAgentDialogComponent, "open").mockImplementation();
    desktopSettingsService.agentAccessEnabled$ = of(true);
    await render();

    row(AGENT_ACCESS_SETTINGS.connectAgent.id).querySelector("button").click();

    expect(open).toHaveBeenCalledWith(dialogService);
    open.mockRestore();
  });

  it("renders a row for every setting its section declares", async () => {
    const declared = Object.values(AGENT_ACCESS_SETTINGS);
    desktopSettingsService.agentAccessEnabled$ = of(true);

    await render();

    expect(declared.length).toBeGreaterThan(0);
    for (const setting of declared) {
      expect(row(setting.id)).not.toBeNull();
    }
  });
});
