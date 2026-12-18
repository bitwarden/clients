import { InjectionToken, WritableSignal, inject, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";

import { SettingDeclaration, SettingOverrides, SettingsSection } from "./setting-definition";
import { SETTINGS_SECTIONS, SettingsStateService } from "./settings-state.service";

const SHOW_OPEN_AT_LOGIN = new InjectionToken<WritableSignal<boolean>>("SHOW_OPEN_AT_LOGIN");

function section(
  settings: SettingDeclaration[],
  setup?: () => Record<string, SettingOverrides>,
): SettingsSection {
  return {
    id: settings.map((setting) => setting.id).join("-"),
    headingKey: "heading",
    component: class {},
    settings: Object.fromEntries(settings.map((setting) => [setting.id, setting])),
    setup,
  };
}

describe("SettingsStateService", () => {
  let showOpenAtLogin: WritableSignal<boolean>;

  const create = (sections: SettingsSection[]) => {
    TestBed.configureTestingModule({
      providers: [
        SettingsStateService,
        { provide: SETTINGS_SECTIONS, useValue: sections },
        { provide: SHOW_OPEN_AT_LOGIN, useValue: showOpenAtLogin },
      ],
    });
    return TestBed.inject(SettingsStateService);
  };

  beforeEach(() => {
    showOpenAtLogin = signal(false);
  });

  it("shows settings without overrides", () => {
    const service = create([
      section([{ id: "runInBackground", labelKey: "runInBackgroundLabel" }]),
    ]);

    expect(service.isVisible()("runInBackground")).toBe(true);
    expect(service.isVisible()("unknown")).toBe(false);
  });

  it("runs section setups in an injection context and follows their visibility", () => {
    const service = create([
      section(
        [
          { id: "runInBackground", labelKey: "runInBackgroundLabel" },
          { id: "openAtLogin", labelKey: "openAtLoginLabel" },
        ],
        () => ({ openAtLogin: { visible: inject(SHOW_OPEN_AT_LOGIN) } }),
      ),
    ]);
    expect(service.isVisible()("runInBackground")).toBe(true);
    expect(service.isVisible()("openAtLogin")).toBe(false);

    showOpenAtLogin.set(true);

    expect(service.isVisible()("openAtLogin")).toBe(true);
  });

  it("applies label and description keys from the overrides", () => {
    const labelKey = signal("boundLabel");
    const service = create([
      section([{ id: "theme", labelKey: "defaultLabel" }], () => ({ theme: { labelKey } })),
      section([{ id: "runInBackground", labelKey: "runInBackgroundLabel" }], () => ({
        runInBackground: { descriptionKey: signal("macDescription") },
      })),
    ]);
    expect(service.text()("theme")?.labelKey).toBe("boundLabel");
    expect(service.text()("runInBackground")).toMatchObject({
      labelKey: "runInBackgroundLabel",
      descriptionKey: "macDescription",
    });

    labelKey.set("updatedLabel");

    expect(service.text()("theme")?.labelKey).toBe("updatedLabel");
    expect(service.text()("unknown")).toBeUndefined();
  });
});
