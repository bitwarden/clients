import { InjectionToken, WritableSignal, inject, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";

import { SettingBinding, SettingCopy } from "../definitions/setting-definition";

import {
  SETTINGS_SEARCH_SECTIONS,
  SettingsSearchStateService,
} from "./settings-search-state.service";
import { SettingsSearchEntry, SettingsSearchSection } from "./settings-search.registry";

const SHOW_SSH_PROMPT = new InjectionToken<WritableSignal<boolean>>("SHOW_SSH_PROMPT");

function entry(id: string, labelKey = `${id}Label`): SettingsSearchEntry {
  return { id, page: "integrations", labelKey, rowId: `settings-row-${id}` };
}

function section(
  entries: SettingsSearchEntry[],
  setup: () => Record<string, SettingBinding> = () => ({}),
): SettingsSearchSection {
  return { entries, setup };
}

describe("SettingsSearchStateService", () => {
  let showSshPrompt: WritableSignal<boolean>;

  const create = (sections: SettingsSearchSection[]) => {
    TestBed.configureTestingModule({
      providers: [
        SettingsSearchStateService,
        { provide: SETTINGS_SEARCH_SECTIONS, useValue: sections },
        { provide: SHOW_SSH_PROMPT, useValue: showSshPrompt },
      ],
    });
    return TestBed.inject(SettingsSearchStateService);
  };

  beforeEach(() => {
    showSshPrompt = signal(false);
  });

  it("lists the entries of every section in order", () => {
    const service = create([
      section([entry("enableSshAgent"), entry("sshAgentPromptBehavior")]),
      section([entry("passkeyProvider")]),
    ]);

    expect(service.entries().map((e) => e.id)).toEqual([
      "enableSshAgent",
      "sshAgentPromptBehavior",
      "passkeyProvider",
    ]);
  });

  it("shows entries without a binding", () => {
    const service = create([section([entry("enableSshAgent")])]);

    expect(service.isVisible()("enableSshAgent")).toBe(true);
    expect(service.isVisible()("unknown")).toBe(false);
  });

  it("runs section setups in an injection context and follows their visibility", () => {
    const service = create([
      section([entry("sshAgentPromptBehavior")], () => ({
        sshAgentPromptBehavior: { visible: inject(SHOW_SSH_PROMPT) },
      })),
    ]);
    expect(service.isVisible()("sshAgentPromptBehavior")).toBe(false);

    showSshPrompt.set(true);

    expect(service.isVisible()("sshAgentPromptBehavior")).toBe(true);
  });

  it("applies copy from the bindings and follows changes to it", () => {
    const copy = signal<SettingCopy>({});
    const service = create([
      section([entry("requireMasterPasswordOnAppRestart", "defaultLabel")], () => ({
        requireMasterPasswordOnAppRestart: { copy },
      })),
      section([entry("runInBackground")], () => ({
        runInBackground: { copy: signal({ descriptionKey: "macDescription" }) },
      })),
    ]);
    const find = (id: string) => service.entries().find((e) => e.id === id)!;
    expect(find("requireMasterPasswordOnAppRestart").labelKey).toBe("defaultLabel");
    expect(find("runInBackground")).toMatchObject({
      labelKey: "runInBackgroundLabel",
      descriptionKey: "macDescription",
    });

    copy.set({ labelKey: "policyLabel" });

    expect(find("requireMasterPasswordOnAppRestart").labelKey).toBe("policyLabel");
  });
});
