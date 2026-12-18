import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { SettingsSearchEntry } from "./settings-search-entry";
import { SettingsSearchComponent, SettingsSearchSelection } from "./settings-search.component";

const TRANSLATIONS: Record<string, string> = {
  general: "General",
  settings: "Settings",
  themeLabel: "Theme",
  languageLabel: "Language",
  pinLabel: "Unlock with PIN",
  screenshotsLabel: "Allow screenshots",
  sharedKeyword: "Preference",
  deviceKeyword: "Device",
  lookKeyword: "Look and feel",
};

const ENTRIES: SettingsSearchEntry[] = [
  {
    id: "theme",
    page: "general",
    labelKey: "themeLabel",
    keywords: ["sharedKeyword", "deviceKeyword", "lookKeyword"],
  },
  {
    id: "language",
    page: "general",
    labelKey: "languageLabel",
    keywords: ["sharedKeyword", "deviceKeyword", "lookKeyword"],
  },
  {
    id: "unlockWithPin",
    page: "general",
    labelKey: "pinLabel",
    keywords: ["sharedKeyword"],
  },
  {
    id: "allowScreenshots",
    page: "general",
    labelKey: "screenshotsLabel",
    keywords: ["sharedKeyword", "deviceKeyword"],
  },
];

describe("SettingsSearchComponent", () => {
  let fixture: ComponentFixture<SettingsSearchComponent>;
  let selected: SettingsSearchSelection[];
  const i18nService = mock<I18nService>();

  const input = () =>
    fixture.nativeElement.querySelector("#settings-search_input_query") as HTMLInputElement;
  const listbox = () => fixture.nativeElement.querySelector("[role='listbox']") as HTMLElement;
  const options = () =>
    Array.from(fixture.nativeElement.querySelectorAll("[role='option']")) as HTMLElement[];
  const status = () =>
    (fixture.nativeElement.querySelector("[role='status']") as HTMLElement).textContent?.trim();
  const empty = () => fixture.nativeElement.querySelector("[data-testid='settings-search-empty']");
  const panel = () =>
    fixture.nativeElement.querySelector("[data-testid='settings-search-panel']") as HTMLElement;

  function type(value: string) {
    input().focus();
    input().dispatchEvent(new FocusEvent("focus"));
    input().value = value;
    input().dispatchEvent(new Event("input"));
    fixture.detectChanges();
  }

  function press(key: string, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
    input().dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  beforeEach(async () => {
    i18nService.t.mockImplementation((key: string, p1?: string | number) =>
      p1 === undefined ? (TRANSLATIONS[key] ?? key) : `${key}:${p1}`,
    );

    await TestBed.configureTestingModule({
      imports: [SettingsSearchComponent],
      providers: [{ provide: I18nService, useValue: i18nService }],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsSearchComponent);
    fixture.componentRef.setInput("entries", ENTRIES);
    selected = [];
    fixture.componentInstance.selected.subscribe((e) => selected.push(e));
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("renders a combobox with an accessible label wired to a listbox", () => {
    const el = input();
    expect(el.getAttribute("role")).toBe("combobox");
    expect(el.getAttribute("aria-autocomplete")).toBe("list");
    expect(el.getAttribute("aria-controls")).toBe(listbox().id);
    expect(el.getAttribute("aria-expanded")).toBe("false");
    expect(el.id).toBe("settings-search_input_query");

    const label = fixture.nativeElement.querySelector(`label[for='${el.id}']`) as HTMLElement;
    expect(label.textContent).toContain("searchSettings");
    expect(listbox().getAttribute("aria-label")).toBe("settingsSearchResults");
  });

  it("shows nothing until the user types", () => {
    expect(panel().hidden).toBe(true);
    expect(options()).toHaveLength(0);
    expect(status()).toBe("");
  });

  it("lists matching settings with a Settings and page breadcrumb", () => {
    type("the");

    expect(input().getAttribute("aria-expanded")).toBe("true");
    expect(panel().hidden).toBe(false);
    expect(options()).toHaveLength(1);
    expect(options()[0].textContent).toContain("Theme");
    const breadcrumb = options()[0].querySelector("[data-testid='settings-search-breadcrumb']");
    expect(breadcrumb?.textContent?.replace(/\s+/g, " ").trim()).toBe("Settings General");
    expect(status()).toBe("settingsSearchOneResult");
  });

  it("announces the result count", () => {
    type("preference");
    expect(options()).toHaveLength(4);
    expect(status()).toBe("settingsSearchResultCount:4");
  });

  it("shows an empty state when nothing matches", () => {
    type("zzz");

    expect(options()).toHaveLength(0);
    expect(input().getAttribute("aria-expanded")).toBe("false");
    expect(listbox().hidden).toBe(true);
    expect(empty()?.textContent).toContain("settingsSearchNoResults");
    expect(status()).toBe("settingsSearchNoResults");
  });

  it("moves the active option with ArrowDown/ArrowUp, wrapping, via aria-activedescendant", () => {
    type("device"); // theme, language, allowScreenshots
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);

    expect(press("ArrowDown").defaultPrevented).toBe(true);
    expect(input().getAttribute("aria-activedescendant")).toBe(options()[0].id);
    expect(options()[0].getAttribute("aria-selected")).toBe("true");
    expect(options()[1].getAttribute("aria-selected")).toBe("false");

    press("ArrowDown");
    press("ArrowDown");
    expect(input().getAttribute("aria-activedescendant")).toBe(options()[2].id);
    press("ArrowDown");
    expect(input().getAttribute("aria-activedescendant")).toBe(options()[0].id);

    press("ArrowUp");
    expect(input().getAttribute("aria-activedescendant")).toBe(options()[2].id);
  });

  it("resets the active option when the query changes", () => {
    type("device");
    press("ArrowDown");
    type("theme");
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
  });

  it("selects the active option on Enter and clears the search", () => {
    type("device");
    press("ArrowDown");
    press("ArrowDown");

    const event = press("Enter");

    expect(event.defaultPrevented).toBe(true);
    expect(selected.map((s) => s.entry.id)).toEqual(["language"]);
    expect(selected[0].viaKeyboard).toBe(true);
    expect(input().value).toBe("");
    expect(panel().hidden).toBe(true);
  });

  it("prevents form submission on Enter without selecting when there are no results", () => {
    type("zzz");
    expect(press("Enter").defaultPrevented).toBe(true);
    expect(selected).toEqual([]);
  });

  it("selects nothing on Enter until an option is active", () => {
    type("device");

    expect(press("Enter").defaultPrevented).toBe(true);
    expect(selected).toEqual([]);
    expect(options()).toHaveLength(3);
  });

  it("resets the active option when the results shrink, so Enter selects nothing", () => {
    type("look");
    press("ArrowDown");
    press("ArrowDown");
    expect(input().getAttribute("aria-activedescendant")).toContain("language");

    fixture.componentRef.setInput(
      "entries",
      ENTRIES.filter((e) => e.id !== "language"),
    );
    fixture.detectChanges();
    expect(input().getAttribute("aria-activedescendant")).toBeNull();
    press("Enter");

    expect(selected).toEqual([]);
  });

  it("ignores keys pressed with a modifier", () => {
    type("device");

    const arrow = press("ArrowDown", { altKey: true });
    const enter = press("Enter", { metaKey: true });

    expect(arrow.defaultPrevented).toBe(false);
    expect(enter.defaultPrevented).toBe(false);
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
    expect(selected).toEqual([]);
  });

  it("ignores keys while an input method is composing text", () => {
    type("the");

    const enter = press("Enter", { isComposing: true });
    const escape = press("Escape", { isComposing: true });

    expect(selected).toEqual([]);
    expect(enter.defaultPrevented).toBe(false);
    expect(escape.defaultPrevented).toBe(false);
    expect(input().value).toBe("the");
    expect(options()).toHaveLength(1);
  });

  it("selects an option on click", () => {
    type("pin");
    options()[0].click();
    fixture.detectChanges();
    expect(selected.map((s) => s.entry.id)).toEqual(["unlockWithPin"]);
    expect(selected[0].viaKeyboard).toBe(false);
  });

  it("closes the list on Escape, then clears the query, stopping propagation each time", () => {
    type("theme");
    press("ArrowDown");
    const outer = jest.fn();
    fixture.nativeElement.addEventListener("keydown", outer);

    const close = press("Escape");

    expect(close.defaultPrevented).toBe(true);
    expect(input().value).toBe("theme");
    expect(panel().hidden).toBe(true);
    expect(input().getAttribute("aria-expanded")).toBe("false");
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);

    const clear = press("Escape");

    expect(clear.defaultPrevented).toBe(true);
    expect(input().value).toBe("");
    expect(options()).toHaveLength(0);
    expect(outer).not.toHaveBeenCalled();
  });

  it("clears the query on Escape when nothing matches", () => {
    type("zzz");

    expect(press("Escape").defaultPrevented).toBe(true);
    expect(input().value).toBe("");
  });

  it("keeps focus in the field when the results panel is pressed", () => {
    type("theme");
    const mousedown = new MouseEvent("mousedown", { bubbles: true, cancelable: true });

    panel().dispatchEvent(mousedown);

    expect(mousedown.defaultPrevented).toBe(true);
  });

  it("lets Escape propagate when the field is already empty", () => {
    const outer = jest.fn();
    fixture.nativeElement.addEventListener("keydown", outer);
    const event = press("Escape");
    expect(event.defaultPrevented).toBe(false);
    expect(outer).toHaveBeenCalled();
  });

  it("clears the query from the clear button and keeps focus in the field", () => {
    type("theme");
    const clear = fixture.nativeElement.querySelector(
      "#settings-search_button_clear",
    ) as HTMLButtonElement;
    expect(clear.getAttribute("aria-label")).toBe("resetSearch");

    clear.click();
    fixture.detectChanges();

    expect(input().value).toBe("");
    expect(document.activeElement).toBe(input());
    expect(fixture.nativeElement.querySelector("#settings-search_button_clear")).toBeNull();
  });

  it("closes the panel when focus leaves the component", () => {
    type("theme");
    fixture.nativeElement.dispatchEvent(
      new FocusEvent("focusout", { relatedTarget: document.body }),
    );
    fixture.detectChanges();

    expect(panel().hidden).toBe(true);
    expect(input().getAttribute("aria-expanded")).toBe("false");
  });
});
