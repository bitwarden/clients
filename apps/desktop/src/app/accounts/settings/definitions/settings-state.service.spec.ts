import { InjectionToken, WritableSignal, inject, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";

import { SettingsSearchEntry } from "../search/settings-search.registry";

import { SettingBinding } from "./setting-definition";
import { SETTINGS_SEARCH_ENTRIES, SettingsStateService } from "./settings-state.service";

const SHOW_SSH_PROMPT = new InjectionToken<WritableSignal<boolean>>("SHOW_SSH_PROMPT");

function entry(
  id: string,
  setup?: () => SettingBinding,
  labelKey = `${id}Label`,
): SettingsSearchEntry {
  return { id, page: "integrations", labelKey, setup };
}

describe("SettingsStateService", () => {
  let showSshPrompt: WritableSignal<boolean>;

  const create = (entries: SettingsSearchEntry[]) => {
    TestBed.configureTestingModule({
      providers: [
        SettingsStateService,
        { provide: SETTINGS_SEARCH_ENTRIES, useValue: entries },
        { provide: SHOW_SSH_PROMPT, useValue: showSshPrompt },
      ],
    });
    return TestBed.inject(SettingsStateService);
  };

  beforeEach(() => {
    showSshPrompt = signal(false);
  });

  it("lists the entries in order", () => {
    const service = create([
      entry("enableSshAgent"),
      entry("sshAgentPromptBehavior"),
      entry("passkeyProvider"),
    ]);

    expect(service.entries().map((e) => e.id)).toEqual([
      "enableSshAgent",
      "sshAgentPromptBehavior",
      "passkeyProvider",
    ]);
  });

  it("shows entries without a binding", () => {
    const service = create([entry("enableSshAgent")]);

    expect(service.isVisible()("enableSshAgent")).toBe(true);
    expect(service.isVisible()("unknown")).toBe(false);
  });

  it("runs setting setups in an injection context and follows their visibility", () => {
    const service = create([
      entry("sshAgentPromptBehavior", () => ({ visible: inject(SHOW_SSH_PROMPT) })),
    ]);
    expect(service.isVisible()("sshAgentPromptBehavior")).toBe(false);

    showSshPrompt.set(true);

    expect(service.isVisible()("sshAgentPromptBehavior")).toBe(true);
  });

  it("leaves settings whose rows are hidden out of the searchable entries", () => {
    const service = create([
      entry("enableSshAgent"),
      entry("sshAgentPromptBehavior", () => ({ visible: inject(SHOW_SSH_PROMPT) })),
    ]);
    expect(service.entries().map((e) => e.id)).toEqual(["enableSshAgent"]);

    showSshPrompt.set(true);

    expect(service.entries().map((e) => e.id)).toEqual([
      "enableSshAgent",
      "sshAgentPromptBehavior",
    ]);
  });

  it("applies label and description keys from the bindings to the entries and the text lookup", () => {
    const labelKey = signal("pinLabel");
    const service = create([
      entry("requireMasterPasswordOnAppRestart", () => ({ labelKey }), "defaultLabel"),
      entry("runInBackground", () => ({ descriptionKey: signal("macDescription") })),
    ]);
    const find = (id: string) => service.entries().find((e) => e.id === id)!;
    expect(find("requireMasterPasswordOnAppRestart").labelKey).toBe("pinLabel");
    expect(find("runInBackground")).toMatchObject({
      labelKey: "runInBackgroundLabel",
      descriptionKey: "macDescription",
    });

    expect(service.text()("runInBackground")?.descriptionKey).toBe("macDescription");

    labelKey.set("policyLabel");

    expect(find("requireMasterPasswordOnAppRestart").labelKey).toBe("policyLabel");
    expect(service.text()("requireMasterPasswordOnAppRestart")?.labelKey).toBe("policyLabel");
    expect(service.text()("unknown")).toBeUndefined();
  });
});
