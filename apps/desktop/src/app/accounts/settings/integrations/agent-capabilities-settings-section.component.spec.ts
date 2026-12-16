import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, Subject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";

import {
  AgentCapabilities,
  AgentCapabilityTier,
  DEFAULT_AGENT_CAPABILITIES,
} from "../../../../autofill/models/agent-access-setting";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { settingsRowId } from "../definitions/setting-definition";
import {
  SETTINGS_SEARCH_SECTIONS,
  SettingsStateService,
} from "../definitions/settings-state.service";

import {
  AGENT_CAPABILITIES_SETTINGS,
  AgentCapabilitiesSettingsSectionComponent,
} from "./agent-capabilities-settings-section.component";

describe("AgentCapabilitiesSettingsSectionComponent", () => {
  let logService: MockProxy<LogService>;
  let component: AgentCapabilitiesSettingsSectionComponent;
  let fixture: ComponentFixture<AgentCapabilitiesSettingsSectionComponent>;

  let desktopSettingsService: MockProxy<DesktopSettingsService>;

  const tiers = Object.values(AgentCapabilityTier);

  async function render() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    desktopSettingsService = mock<DesktopSettingsService>();
    const i18nService = mock<I18nService>();
    logService = mock<LogService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopSettingsService.agentAccessCapabilities$ = of({ ...DEFAULT_AGENT_CAPABILITIES });
    desktopSettingsService.setAgentAccessCapability.mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [AgentCapabilitiesSettingsSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_SEARCH_SECTIONS, useValue: [] },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AgentCapabilitiesSettingsSectionComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => fixture.destroy());

  it("logs a failed save instead of throwing", async () => {
    await component.ngOnInit();
    desktopSettingsService.setAgentAccessCapability.mockRejectedValue(new Error("disk"));

    await expect(component["saveCapability"]("write", true)).resolves.toBeUndefined();

    expect(logService.error).toHaveBeenCalled();
  });

  it.each(tiers)("saves the %s capability when it is switched", async (tier) => {
    await component.ngOnInit();

    await component["saveCapability"](tier, true);

    expect(desktopSettingsService.setAgentAccessCapability).toHaveBeenCalledWith(tier, true);
  });

  it("saves a capability when the user toggles its switch", async () => {
    await render();
    const row = fixture.nativeElement.querySelector(
      `#${settingsRowId(AGENT_CAPABILITIES_SETTINGS.write.id)}`,
    );

    row.querySelector("input").click();

    expect(desktopSettingsService.setAgentAccessCapability).toHaveBeenCalledWith("write", true);
  });

  it("loads the stored capabilities without saving them again", async () => {
    const stored: AgentCapabilities = {
      read: false,
      write: true,
      delete: true,
      sends: false,
    };
    desktopSettingsService.agentAccessCapabilities$ = of(stored);

    await component.ngOnInit();

    expect(component["form"].value).toEqual(stored);
    expect(desktopSettingsService.setAgentAccessCapability).not.toHaveBeenCalled();
  });

  it("follows the stored capabilities when they change elsewhere", async () => {
    const capabilities$ = new BehaviorSubject<AgentCapabilities>({ ...DEFAULT_AGENT_CAPABILITIES });
    desktopSettingsService.agentAccessCapabilities$ = capabilities$;
    await component.ngOnInit();
    expect(component["form"].value.sends).toBe(false);

    capabilities$.next({ ...DEFAULT_AGENT_CAPABILITIES, sends: true });

    expect(component["form"].value.sends).toBe(true);
    expect(desktopSettingsService.setAgentAccessCapability).not.toHaveBeenCalled();
  });

  describe("before the stored capabilities load", () => {
    const input = (tier: AgentCapabilityTier) =>
      fixture.nativeElement.querySelector(
        `#${settingsRowId(AGENT_CAPABILITIES_SETTINGS[tier].id)} input`,
      ) as HTMLInputElement;

    it("keeps the switches disabled, then shows the stored values enabled", async () => {
      const stored$ = new Subject<AgentCapabilities>();
      desktopSettingsService.agentAccessCapabilities$ = stored$;
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      for (const tier of tiers) {
        expect(input(tier).getAttribute("aria-disabled")).toBe("true");
      }
      input("write").click();
      expect(desktopSettingsService.setAgentAccessCapability).not.toHaveBeenCalled();

      stored$.next({ read: true, write: true, delete: false, sends: true });
      await fixture.whenStable();
      fixture.detectChanges();

      for (const tier of tiers) {
        expect(input(tier).getAttribute("aria-disabled")).toBe("false");
      }
      expect(input("write").checked).toBe(true);
      expect(input("sends").checked).toBe(true);
      expect(input("delete").checked).toBe(false);
      expect(desktopSettingsService.setAgentAccessCapability).not.toHaveBeenCalled();
    });
  });

  it("declares a setting for every capability tier", () => {
    expect(Object.keys(AGENT_CAPABILITIES_SETTINGS).sort()).toEqual([...tiers].sort());
  });

  it("renders the intro and a row for every setting it declares", async () => {
    await render();

    expect(fixture.nativeElement.textContent).toContain("agentAccessCapabilitiesDesc");
    for (const setting of Object.values(AGENT_CAPABILITIES_SETTINGS)) {
      expect(fixture.nativeElement.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });
});
