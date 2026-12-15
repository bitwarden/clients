import { InjectionToken, WritableSignal, inject, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";

import { SettingDeclaration, SettingsSection } from "./setting-definition";
import { SETTINGS_SECTIONS, SettingsStateService } from "./settings-state.service";

const SHOW_OPEN_AT_LOGIN = new InjectionToken<WritableSignal<boolean>>("SHOW_OPEN_AT_LOGIN");

function section(settings: SettingDeclaration[]): SettingsSection {
  return {
    id: settings.map((setting) => setting.id).join("-"),
    headingKey: "heading",
    component: class {},
    settings,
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
    const service = create([
      section([{ id: "runInBackground", labelKey: "runInBackgroundLabel" }]),
    ]);

    expect(service.isVisible()("runInBackground")).toBe(true);
    expect(service.isVisible()("unknown")).toBe(false);
  });

  it("runs setting setups in an injection context and follows their visibility", () => {
    const service = create([
      section([
        { id: "runInBackground", labelKey: "runInBackgroundLabel" },
        {
          id: "openAtLogin",
          labelKey: "openAtLoginLabel",
          setup: () => ({ visible: inject(SHOW_OPEN_AT_LOGIN) }),
        },
      ]),
    ]);
    expect(service.isVisible()("runInBackground")).toBe(true);
    expect(service.isVisible()("openAtLogin")).toBe(false);

    showOpenAtLogin.set(true);

    expect(service.isVisible()("openAtLogin")).toBe(true);
  });

  it("applies label and description keys from the bindings", () => {
    const labelKey = signal("boundLabel");
    const service = create([
      section([{ id: "theme", labelKey: "defaultLabel", setup: () => ({ labelKey }) }]),
      section([
        {
          id: "runInBackground",
          labelKey: "runInBackgroundLabel",
          setup: () => ({ descriptionKey: signal("macDescription") }),
        },
      ]),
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
