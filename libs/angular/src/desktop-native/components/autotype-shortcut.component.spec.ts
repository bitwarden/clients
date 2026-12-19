import { readFileSync } from "fs";
import { join } from "path";

import { ComponentFixture, TestBed } from "@angular/core/testing";
import { AbstractControl, ValidationErrors } from "@angular/forms";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { AutotypeShortcutComponent } from "./autotype-shortcut.component";

describe("AutotypeShortcutComponent inline field", () => {
  let field: AutotypeShortcutComponent;
  let fixture: ComponentFixture<AutotypeShortcutComponent>;

  beforeEach(() => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockReturnValue("Invalid shortcut");
    fixture = TestBed.configureTestingModule({
      providers: [{ provide: I18nService, useValue: i18nService }],
    }).createComponent(AutotypeShortcutComponent);
    fixture.componentRef.setInput("inline", true);
    field = fixture.componentInstance;
  });

  const keydown = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

  it("shows, captures, and clears a shortcut without taking Tab or Escape", () => {
    const emitted: (string[] | null)[] = [];
    field.shortcutChange.subscribe((keys) => emitted.push(keys));
    fixture.componentRef.setInput("shortcut", ["Control", "Super", "K"]);
    fixture.detectChanges();

    expect(field.setShortcutForm.controls.shortcut.value).toBe("Ctrl + Win + K");

    fixture.componentRef.setInput("shortcut", ["Control", "K"]);
    fixture.detectChanges();
    expect(field.setShortcutForm.controls.shortcut.value).toBe("Ctrl + K");

    for (const init of [
      { key: "@", code: "KeyQ", altKey: true, ctrlKey: true },
      { key: "1", ctrlKey: true },
      { key: "k", ctrlKey: true, shiftKey: true },
      { key: "k", ctrlKey: true, altKey: true, metaKey: true },
    ]) {
      field.onShortcutKeydown(keydown(init));
    }
    expect(field.setShortcutForm.controls.shortcut.value).toBe("Ctrl + K");
    expect(emitted).toEqual([]);

    field.onShortcutKeydown(keydown({ key: "a", code: "KeyQ", altKey: true, ctrlKey: true }));
    expect(field.setShortcutForm.controls.shortcut.value).toBe("Ctrl + Alt + A");

    field.onShortcutKeydown(keydown({ key: "k", metaKey: true }));
    expect(field.setShortcutForm.controls.shortcut.value).toBe("Win + K");

    for (const key of ["Tab", "Escape"]) {
      const event = keydown({ key, cancelable: true });
      field.onShortcutKeydown(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(field.setShortcutForm.controls.shortcut.value).toBe("Win + K");

    const backspace = keydown({ key: "Backspace", cancelable: true });
    field.onShortcutKeydown(backspace);

    expect(backspace.defaultPrevented).toBe(true);
    expect(field.setShortcutForm.controls.shortcut.value).toBe("");
    expect(emitted).toEqual([["Control", "Alt", "A"], ["Super", "K"], null]);
  });

  it("is required when empty and touched, and ignores pasted text", () => {
    field.setShortcutForm.controls.shortcut.markAsTouched();
    expect(field.setShortcutForm.controls.shortcut.errors).toEqual({ required: true });

    const event = new Event("paste", { cancelable: true });
    field.onShortcutTextInsert(event);

    expect(event.defaultPrevented).toBe(true);
    expect(field.setShortcutForm.controls.shortcut.value).toBe("");
  });
});

describe("AutotypeShortcutComponent dialog", () => {
  let fixture: ComponentFixture<AutotypeShortcutComponent>;

  beforeAll(() => {
    // IntersectionObserver is not available in JSDOM; mock it so DialogComponent scroll detection doesn't throw.
    Object.defineProperty(window, "IntersectionObserver", {
      writable: true,
      configurable: true,
      value: jest.fn().mockImplementation(() => ({
        observe: jest.fn(),
        unobserve: jest.fn(),
        disconnect: jest.fn(),
      })),
    });
  });

  // The dialog is only opened by the desktop app, so render it with desktop's English copy.
  const desktopMessages: Record<string, { message: string }> = JSON.parse(
    readFileSync(
      join(__dirname, "../../../../../apps/desktop/src/locales/en/messages.json"),
      "utf8",
    ),
  );

  beforeEach(() => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => {
      const entry = desktopMessages[key];
      if (entry === undefined) {
        throw new Error(`No desktop en message for ${key}`);
      }
      return entry.message;
    });
    fixture = TestBed.configureTestingModule({
      providers: [{ provide: I18nService, useValue: i18nService }],
    }).createComponent(AutotypeShortcutComponent);
    fixture.detectChanges();
  });

  const query = (selector: string): HTMLElement =>
    fixture.nativeElement.querySelector(selector) as HTMLElement;

  it("renders the edit shortcut copy from the design", () => {
    expect(query("[bitDialogTitle]").textContent?.trim()).toBe("Edit shortcut");
    expect(query("[bitDialogContent] p").textContent?.trim()).toBe(
      "Edit the keyboard shortcut used to autofill into desktop apps.",
    );
    expect(query("bit-label").textContent).toContain("Keyboard shortcut");
    expect(query("bit-hint").textContent?.trim()).toBe("Include Ctrl, Alt, or Win and 1 letter.");
  });

  it("marks the shortcut input as required and focuses it on open", async () => {
    await fixture.whenStable();
    const input = query("#autotype-shortcut_input_dialog-keyboard-shortcut") as HTMLInputElement;

    expect(input.required).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it("shows an inline required error when saved empty", async () => {
    (query("button[type=submit]") as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(query("bit-error")?.textContent?.trim()).toBe("Input is required.");
  });

  it("lets Tab and Escape through so keyboard users can leave the input", () => {
    for (const init of [{ key: "Tab" }, { key: "Tab", shiftKey: true }, { key: "Escape" }]) {
      const event = new KeyboardEvent("keydown", { ...init, cancelable: true });
      fixture.componentInstance.onShortcutKeydown(event);
      expect(event.defaultPrevented).toBe(false);
    }
  });

  it("shows Ctrl instead of Control for a captured shortcut", () => {
    fixture.componentInstance.onShortcutKeydown(
      new KeyboardEvent("keydown", { key: "k", ctrlKey: true }),
    );
    fixture.detectChanges();

    const input = query("#autotype-shortcut_input_dialog-keyboard-shortcut") as HTMLInputElement;
    expect(input.value).toBe("Ctrl + K");
  });
});

describe("AutotypeShortcutComponent", () => {
  let component: AutotypeShortcutComponent;
  let validator: (control: AbstractControl) => ValidationErrors | null;
  let i18nService: MockProxy<I18nService>;

  beforeEach(() => {
    i18nService = mock<I18nService>();
    i18nService.t.mockReturnValue("Invalid shortcut");
    TestBed.configureTestingModule({
      providers: [{ provide: I18nService, useValue: i18nService }],
    });
    component = TestBed.runInInjectionContext(() => new AutotypeShortcutComponent());
    validator = component["shortcutCombinationValidator"]();
  });

  describe("shortcutCombinationValidator", () => {
    const createControl = (value: string | null): AbstractControl =>
      ({
        value,
      }) as AbstractControl;

    describe("valid shortcuts", () => {
      it("should accept single modifier with letter", () => {
        const validShortcuts = [
          "Control+A",
          "Alt+B",
          "Win+D",
          "control+e", // case insensitive
          "ALT+F",
          "WIN+H",
        ];

        validShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toBeNull();
        });
      });

      it("should accept two modifiers with letter", () => {
        const validShortcuts = ["Control+Alt+A", "Control+Win+C", "Alt+Win+D", "Alt+Win+E"];

        validShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toBeNull();
        });
      });

      it("should accept modifiers in different orders", () => {
        const validShortcuts = ["Alt+Control+A", "Win+Control+B", "Win+Alt+C"];

        validShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toBeNull();
        });
      });
    });

    describe("invalid shortcuts", () => {
      it("should reject shortcuts without modifiers", () => {
        const invalidShortcuts = ["A", "B", "Z", "1", "9"];

        invalidShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toEqual({ invalidShortcut: { message: "Invalid shortcut" } });
        });
      });

      it("should reject shortcuts with invalid base keys", () => {
        const invalidShortcuts = [
          "Control+1",
          "Alt+2",
          "Win+4",
          "Control+!",
          "Alt+@",
          "Alt+#",
          "Win+$",
          "Control+Space",
          "Alt+Enter",
          "Control+Tab",
          "Win+Escape",
        ];

        invalidShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toEqual({ invalidShortcut: { message: "Invalid shortcut" } });
        });
      });

      it("should reject shortcuts with only modifiers", () => {
        const invalidShortcuts = [
          "Control",
          "Alt",
          "Win",
          "Control+Alt",
          "Control+Win",
          "Control+Alt+Win",
        ];

        invalidShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toEqual({ invalidShortcut: { message: "Invalid shortcut" } });
        });
      });

      it("should accept the displayed format", () => {
        const validShortcuts = ["Ctrl + Alt + L", "Win + K", "Ctrl+A", "Alt + Win + B"];

        validShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toBeNull();
        });
      });

      it("should reject shortcuts with invalid modifier names", () => {
        const invalidShortcuts = ["Command+A", "Meta+A", "Cmd+A", "Invalid+A"];

        invalidShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toEqual({ invalidShortcut: { message: "Invalid shortcut" } });
        });
      });

      it("should reject shortcuts with multiple base keys", () => {
        const invalidShortcuts = ["Control+A+B", "Alt+Ctrl+Win"];

        invalidShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toEqual({ invalidShortcut: { message: "Invalid shortcut" } });
        });
      });

      it("should reject a repeated modifier", () => {
        expect(validator(createControl("Alt+Alt+K"))).toEqual({
          invalidShortcut: { message: "Invalid shortcut" },
        });
      });

      it("should reject shortcuts with more than two modifiers", () => {
        const invalidShortcuts = [
          "Control+Alt+Win+A",
          "Control+Alt+Win+B",
          "Control+Alt+Win+C",
          "Alt+Control+Win+D",
        ];

        invalidShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toEqual({ invalidShortcut: { message: "Invalid shortcut" } });
        });
      });

      it("should reject shortcuts with extra characters", () => {
        const invalidShortcuts = [
          "Control+A+",
          "+Control+A",
          "Control++A",
          "Control+A+Extra",
          "Control A",
          "Control-A",
          "Control.A",
        ];

        invalidShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toEqual({ invalidShortcut: { message: "Invalid shortcut" } });
        });
      });

      it("should reject empty or whitespace shortcuts", () => {
        // Empty string is handled by required validator
        const controlEmpty = createControl("");
        expect(validator(controlEmpty)).toBeNull();

        // Whitespace strings are invalid shortcuts
        const whitespaceShortcuts = [" ", "  ", "\t", "\n"];

        whitespaceShortcuts.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toEqual({ invalidShortcut: { message: "Invalid shortcut" } });
        });
      });
    });

    describe("edge cases", () => {
      it("should handle null and undefined values", () => {
        const controlNull = createControl(null);
        const controlUndefined = createControl(undefined as any);

        expect(validator(controlNull)).toBeNull();
        expect(validator(controlUndefined)).toBeNull();
      });

      it("should handle non-string values", () => {
        const controlNumber = createControl(123 as any);
        const controlObject = createControl({} as any);
        const controlArray = createControl([] as any);

        expect(validator(controlNumber)).toEqual({
          invalidShortcut: { message: "Invalid shortcut" },
        });
        expect(validator(controlObject)).toEqual({
          invalidShortcut: { message: "Invalid shortcut" },
        });
        // Empty array becomes empty string when converted to string, which is handled by required validator
        expect(validator(controlArray)).toBeNull();
      });

      it("should handle very long strings", () => {
        const longString = "Control+Alt+Win+A".repeat(100);
        const control = createControl(longString);
        const result = validator(control);
        expect(result).toEqual({ invalidShortcut: { message: "Invalid shortcut" } });
      });
    });

    describe("modifier combinations", () => {
      it("should accept all possible single modifier combinations", () => {
        const modifiers = ["Control", "Alt", "Win"];

        modifiers.forEach((modifier) => {
          const control = createControl(`${modifier}+A`);
          const result = validator(control);
          expect(result).toBeNull();
        });
      });

      it("should accept all possible two-modifier combinations", () => {
        const combinations = ["Control+Alt+A", "Control+Win+A", "Alt+Win+A"];

        combinations.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toBeNull();
        });
      });

      it("should reject all three-modifier combinations", () => {
        const combinations = ["Control+Alt+Win+A", "Alt+Control+Win+A", "Win+Alt+Control+A"];

        combinations.forEach((shortcut) => {
          const control = createControl(shortcut);
          const result = validator(control);
          expect(result).toEqual({ invalidShortcut: { message: "Invalid shortcut" } });
        });
      });
    });
  });
});
