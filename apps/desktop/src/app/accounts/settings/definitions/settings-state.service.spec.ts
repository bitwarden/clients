import { InjectionToken, WritableSignal, inject, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";

import { SettingBinding, SettingsSection } from "./setting-definition";
import { SETTINGS_SECTIONS, SettingsStateService } from "./settings-state.service";

const SHOW_OPEN_AT_LOGIN = new InjectionToken<WritableSignal<boolean>>("SHOW_OPEN_AT_LOGIN");

function section(
  ids: string[],
  setup?: () => Record<string, SettingBinding>,
  labelKey = (id: string) => `${id}Label`,
): SettingsSection {
  return {
    id: ids.join("-"),
    headingKey: "heading",
    component: class {},
    settings: ids.map((id) => ({ id, labelKey: labelKey(id) })),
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

  it("shows settings without a binding", () => {
    const service = create([section(["runInBackground"])]);

    expect(service.isVisible()("runInBackground")).toBe(true);
    expect(service.isVisible()("unknown")).toBe(false);
  });

  it("runs section setups in an injection context and follows their visibility", () => {
    const service = create([
      section(["runInBackground", "openAtLogin"], () => ({
        openAtLogin: { visible: inject(SHOW_OPEN_AT_LOGIN) },
      })),
    ]);
    expect(service.isVisible()("runInBackground")).toBe(true);
    expect(service.isVisible()("openAtLogin")).toBe(false);

    showOpenAtLogin.set(true);

    expect(service.isVisible()("openAtLogin")).toBe(true);
  });

  it("applies label and description keys from the bindings", () => {
    const labelKey = signal("boundLabel");
    const service = create([
      section(
        ["theme"],
        () => ({ theme: { labelKey } }),
        () => "defaultLabel",
      ),
      section(["runInBackground"], () => ({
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
