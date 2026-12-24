import { Dialog, DialogRef } from "@angular/cdk/dialog";
import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormControl, ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { MenuModule, MenuTriggerForDirective } from "../menu";
import { dialogOver, dialogWith } from "../utils/dialog-mock";
import { I18nMockService } from "../utils/i18n-mock.service";

import { SearchOptionDirective } from "./search-option.directive";
import { SearchComponent } from "./search.component";

@Component({
  imports: [SearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<bit-search [useKeyShortcuts]="useKeyShortcuts()" [disabled]="disabled()" />`,
})
class HostComponent {
  readonly useKeyShortcuts = signal(true);
  readonly disabled = signal(false);
}

const i18nMock = () =>
  new I18nMockService({
    search: "Search",
    resetSearch: "Reset search",
    clearSearchTooltip: "Clear search",
    keyEscape: "Esc",
    keyControl: "Ctrl",
    keyCommand: "Command",
  });

describe("SearchComponent", () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let openDialogs: DialogRef[];
  let reachedDocument: jest.Mock;

  const input = () => fixture.nativeElement.querySelector("input") as HTMLInputElement;

  const keydown = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent("keydown", { ...init, cancelable: true });
    document.dispatchEvent(event);
    return event;
  };

  const expectFocused = (event: KeyboardEvent) => {
    expect(document.activeElement).toBe(input());
    expect(event.defaultPrevented).toBe(true);
  };

  const expectIgnored = (event: KeyboardEvent) => {
    expect(document.activeElement).not.toBe(input());
    expect(event.defaultPrevented).toBe(false);
  };

  beforeEach(async () => {
    openDialogs = [];
    reachedDocument = jest.fn();
    document.addEventListener("keydown", reachedDocument);

    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: Dialog, useValue: dialogWith(openDialogs) },
        { provide: I18nService, useFactory: i18nMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    document.removeEventListener("keydown", reachedDocument);
  });

  const setText = async (text: string) => {
    input().value = text;
    input().dispatchEvent(new Event("input"));
    await fixture.whenStable();
    fixture.detectChanges();
  };

  // Dispatched on the input so it bubbles through the form handler, the way a real press does.
  const escape = async (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
      ...init,
    });
    input().dispatchEvent(event);
    // `ngModel` writes back through a microtask, so the DOM only catches up after settling.
    await fixture.whenStable();
    fixture.detectChanges();
    return event;
  };

  describe("the ⌘/Ctrl+F shortcut", () => {
    it.each([{ metaKey: true }, { ctrlKey: true }])("focuses the input on %o", (modifier) => {
      const event = keydown({ key: "f", ...modifier });

      expectFocused(event);
    });

    it("is a noop without the shortcuts opt-in", () => {
      host.useKeyShortcuts.set(false);
      fixture.detectChanges();

      const event = keydown({ key: "f", metaKey: true });

      expectIgnored(event);
    });

    it("is a noop while disabled", () => {
      host.disabled.set(true);
      fixture.detectChanges();

      const event = keydown({ key: "f", metaKey: true });

      expectIgnored(event);
    });

    it("is a noop for an unmodified F", () => {
      const event = keydown({ key: "f" });

      expectIgnored(event);
    });

    it("is a noop for an ambiguous Cmd+Ctrl+F", () => {
      const event = keydown({ key: "f", metaKey: true, ctrlKey: true });

      expectIgnored(event);
    });

    it("selects the existing term, so a second press replaces rather than appends", async () => {
      await setText("secrets");
      input().setSelectionRange(7, 7);

      keydown({ key: "f", metaKey: true });

      expect(input().selectionStart).toBe(0);
      expect(input().selectionEnd).toBe(7);
    });
  });

  describe("with a dialog open", () => {
    it("is a noop for a search behind the dialog", () => {
      openDialogs.push(dialogOver(document.createElement("div")));

      const event = keydown({ key: "f", metaKey: true });

      expectIgnored(event);
    });

    it("still focuses a search inside the dialog", () => {
      openDialogs.push(dialogOver(document.body));

      const event = keydown({ key: "f", metaKey: true });

      expectFocused(event);
    });
  });

  describe("Escape", () => {
    it("clears a field that has text", async () => {
      await setText("secrets");

      const event = await escape();

      expect(input().value).toBe("");
      expect(event.defaultPrevented).toBe(true);
    });

    it("clears regardless of the shortcuts opt-in", async () => {
      host.useKeyShortcuts.set(false);
      fixture.detectChanges();
      await setText("secrets");

      await escape();

      expect(input().value).toBe("");
    });

    it("stops propagating once it clears, so an enclosing overlay stays open", async () => {
      await setText("secrets");

      await escape();

      expect(reachedDocument).not.toHaveBeenCalled();
    });

    it("leaves an empty field alone and keeps propagating", async () => {
      const event = await escape();

      expect(event.defaultPrevented).toBe(false);
      expect(reachedDocument).toHaveBeenCalled();
    });

    it("is a noop for a modified Escape", async () => {
      await setText("secrets");

      const event = await escape({ shiftKey: true });

      expect(input().value).toBe("secrets");
      expect(event.defaultPrevented).toBe(false);
      expect(reachedDocument).toHaveBeenCalled();
    });
  });

  describe("shortcut hints", () => {
    // One entry per `bit-kbd`, each listing the keys it renders.
    const hints = () =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll("bit-kbd")).map((badge) =>
        Array.from(badge.querySelectorAll("kbd")).map((key) => key.textContent?.trim()),
      );

    it("renders the ⌘/Ctrl+F and Esc hints while the field is empty", () => {
      expect(hints()).toEqual([["Ctrl", "F"], ["Esc"]]);
    });

    it("renders no hint once the field has text", async () => {
      await setText("secrets");

      expect(hints()).toEqual([]);
    });

    it.each([
      ["without the opt-in", () => host.useKeyShortcuts.set(false)],
      ["while disabled", () => host.disabled.set(true)],
    ])("renders no hint %s", (_, arrange) => {
      arrange();
      fixture.detectChanges();

      expect(hints()).toEqual([]);
    });

    it("advertises the shortcut when opted in", () => {
      expect(input().getAttribute("aria-keyshortcuts")).toBe("Control+f Meta+f");
    });

    it.each([
      ["without the opt-in", () => host.useKeyShortcuts.set(false)],
      ["while disabled", () => host.disabled.set(true)],
    ])("omits aria-keyshortcuts %s", (_, arrange) => {
      arrange();
      fixture.detectChanges();

      expect(input().getAttribute("aria-keyshortcuts")).toBeNull();
    });
  });
});

// `bit-menu` with a dialog role closes on Escape (menu-trigger-for.directive.ts), so a search
// nested inside one must not let a clearing Escape through.
describe("SearchComponent inside a dialog-role menu", () => {
  @Component({
    imports: [MenuModule, SearchComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
      <bit-search [useKeyShortcuts]="true" placeholder="page" />
      <button type="button" [bitMenuTriggerFor]="menu">Filter</button>
      <bit-menu #menu ariaRole="dialog">
        <bit-search [useKeyShortcuts]="true" placeholder="menu" />
      </bit-menu>
    `,
  })
  class MenuHostComponent {}

  let fixture: ComponentFixture<MenuHostComponent>;
  let consoleError: jest.SpyInstance;

  // Opening a CDK overlay makes JSDOM parse the library's stylesheets, which it cannot do.
  // Same suppression as menu.component.spec.ts.
  beforeAll(() => {
    // eslint-disable-next-line no-console
    const original = console.error;
    consoleError = jest.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      if (args[0] instanceof Error && args[0].message.includes("Could not parse CSS stylesheet")) {
        return;
      }
      original(...args);
    });
  });

  afterAll(() => consoleError.mockRestore());

  const panel = () => document.querySelector(".bit-menu-panel");
  const input = () => document.querySelector(".bit-menu-panel input") as HTMLInputElement;

  const setText = async (text: string) => {
    input().value = text;
    input().dispatchEvent(new Event("input"));
    await fixture.whenStable();
    fixture.detectChanges();
  };

  const escape = async () => {
    input().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MenuHostComponent],
      providers: [
        { provide: Dialog, useValue: dialogWith([]) },
        { provide: I18nService, useFactory: i18nMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MenuHostComponent);
    fixture.detectChanges();

    fixture.debugElement
      .query(By.directive(MenuTriggerForDirective))
      .injector.get(MenuTriggerForDirective)
      .toggleMenu();
    fixture.detectChanges();
  });

  it("takes two presses: the first clears the field, the second closes the menu", async () => {
    await setText("secrets");

    await escape();

    expect(input().value).toBe("");
    expect(panel()).toBeTruthy();

    await escape();

    expect(panel()).toBeFalsy();
  });

  it("closes the menu on the first press when the field is empty", async () => {
    await escape();

    expect(panel()).toBeFalsy();
  });

  it("gives \u2318/Ctrl+F to the search inside the menu, not the page-level one", () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "f", metaKey: true }));
    fixture.detectChanges();

    expect(document.activeElement).toBe(input());
  });
});

describe("SearchComponent arbitration", () => {
  @Component({
    imports: [SearchComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
      <bit-search [useKeyShortcuts]="true" placeholder="first" />
      @if (showSecond()) {
        <bit-search [useKeyShortcuts]="true" placeholder="second" />
      }
    `,
  })
  class TwoSearchHostComponent {
    readonly showSecond = signal(true);
  }

  let fixture: ComponentFixture<TwoSearchHostComponent>;
  let host: TwoSearchHostComponent;

  const inputs = () =>
    Array.from(fixture.nativeElement.querySelectorAll("input")) as HTMLInputElement[];

  const press = () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "f", metaKey: true }));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TwoSearchHostComponent],
      providers: [
        { provide: Dialog, useValue: dialogWith([]) },
        { provide: I18nService, useFactory: i18nMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TwoSearchHostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("focuses exactly one input when two shortcut-enabled searches share a page", () => {
    press();

    const focused = inputs().filter((input) => input === document.activeElement);
    expect(focused).toHaveLength(1);
  });

  it("releases the shortcut when its owner is destroyed", () => {
    press();
    const second = inputs()[1];
    expect(document.activeElement).toBe(second);

    host.showSecond.set(false);
    fixture.detectChanges();
    press();

    expect(document.activeElement).toBe(inputs()[0]);
  });
});

describe("SearchComponent when the form reverts a change before the next render", () => {
  @Component({
    imports: [ReactiveFormsModule, SearchComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<bit-search [formControl]="ctrl" />`,
  })
  class FormHostComponent {
    readonly ctrl = new FormControl("a", { nonNullable: true });
  }

  it("shows the reverted text", async () => {
    await TestBed.configureTestingModule({
      imports: [FormHostComponent],
      providers: [
        { provide: Dialog, useValue: dialogWith([]) },
        { provide: I18nService, useFactory: i18nMock },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(FormHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector("input") as HTMLInputElement;
    expect(input.value).toBe("a");
    const ctrl = fixture.componentInstance.ctrl;
    ctrl.valueChanges.subscribe(() => ctrl.setValue("a", { emitEvent: false }));

    input.value = "ab";
    input.dispatchEvent(new Event("input"));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(ctrl.value).toBe("a");
    expect(input.value).toBe("a");
  });
});

describe("SearchComponent as a combobox", () => {
  @Component({
    imports: [SearchComponent, SearchOptionDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
      <bit-search [combobox]="combobox()">
        @for (item of items; track item) {
          <div bitSearchOption (selected)="picked.push([item, $event.type])">{{ item }}</div>
        }
      </bit-search>
    `,
  })
  class ComboboxHostComponent {
    readonly combobox = signal(true);
    readonly items = ["one", "two", "three"];
    readonly picked: [string, string][] = [];
  }

  let fixture: ComponentFixture<ComboboxHostComponent>;
  let reachedDocument: jest.Mock;

  const input = () => fixture.nativeElement.querySelector("input") as HTMLInputElement;
  const options = () =>
    Array.from(fixture.nativeElement.querySelectorAll("[role=option]")) as HTMLElement[];
  const picked = () => fixture.componentInstance.picked;

  const setText = async (text: string) => {
    input().value = text;
    input().dispatchEvent(new Event("input"));
    await fixture.whenStable();
    fixture.detectChanges();
  };

  const press = async (key: string) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    input().dispatchEvent(event);
    await fixture.whenStable();
    fixture.detectChanges();
    return event;
  };

  beforeEach(async () => {
    reachedDocument = jest.fn();
    document.addEventListener("keydown", reachedDocument);

    await TestBed.configureTestingModule({
      imports: [ComboboxHostComponent],
      providers: [
        { provide: Dialog, useValue: dialogWith([]) },
        { provide: I18nService, useFactory: i18nMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ComboboxHostComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    document.removeEventListener("keydown", reachedDocument);
  });

  it("renders none of the combobox attributes without the opt-in", () => {
    fixture.componentInstance.combobox.set(false);
    fixture.detectChanges();

    for (const attr of [
      "role",
      "aria-autocomplete",
      "aria-controls",
      "aria-expanded",
      "aria-activedescendant",
    ]) {
      expect(input().hasAttribute(attr)).toBe(false);
    }
  });

  it("expands once the user types", async () => {
    expect(input().getAttribute("aria-expanded")).toBe("false");

    await setText("o");

    expect(input().getAttribute("aria-expanded")).toBe("true");
    expect(input().getAttribute("aria-controls")).toBe(
      fixture.nativeElement.querySelector("[role=listbox]").id,
    );
  });

  it("ArrowDown starts at the first option and wraps past the last", async () => {
    await setText("o");

    await press("ArrowDown");
    expect(input().getAttribute("aria-activedescendant")).toBe(options()[0].id);
    expect(options()[0].getAttribute("aria-selected")).toBe("true");

    await press("ArrowDown");
    await press("ArrowDown");
    await press("ArrowDown");
    expect(input().getAttribute("aria-activedescendant")).toBe(options()[0].id);
  });

  it("ArrowUp starts at the last option", async () => {
    await setText("o");

    await press("ArrowUp");

    expect(input().getAttribute("aria-activedescendant")).toBe(options()[2].id);
  });

  it("typing clears the active option", async () => {
    await setText("o");
    await press("ArrowDown");

    await setText("on");

    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
  });

  it("Enter selects the active option and collapses the list", async () => {
    await setText("o");
    await press("ArrowDown");
    await press("ArrowDown");

    const event = await press("Enter");

    expect(picked()).toEqual([["two", "keydown"]]);
    expect(event.defaultPrevented).toBe(true);
    expect(input().getAttribute("aria-expanded")).toBe("false");
  });

  it("Enter without an active option selects nothing", async () => {
    await setText("o");

    const event = await press("Enter");

    expect(picked()).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });

  it("selects an option on click", async () => {
    await setText("o");

    options()[2].click();
    fixture.detectChanges();

    expect(picked()).toEqual([["three", "click"]]);
    expect(input().getAttribute("aria-expanded")).toBe("false");
  });

  it("Esc collapses the list before it clears the field", async () => {
    await setText("o");
    await press("ArrowDown");
    reachedDocument.mockClear();

    await press("Escape");

    expect(input().getAttribute("aria-expanded")).toBe("false");
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
    expect(input().value).toBe("o");
    expect(reachedDocument).not.toHaveBeenCalled();

    await press("Escape");

    expect(input().value).toBe("");
  });

  it("collapses when the input loses focus", async () => {
    await setText("o");

    input().dispatchEvent(new FocusEvent("blur"));
    fixture.detectChanges();

    expect(input().getAttribute("aria-expanded")).toBe("false");
  });
});
