import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormControl, FormGroup, ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { NgSelectComponent } from "@ng-select/ng-select";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { SelectComponent } from "./select.component";
import { SelectModule } from "./select.module";

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectModule, ReactiveFormsModule],
  template: `
    <form [formGroup]="form">
      <bit-select formControlName="fruits"></bit-select>
    </form>
  `,
})
export class TestFormComponent {
  readonly form = new FormGroup({
    fruits: new FormControl<"apple" | "pear" | "banana">("apple"),
  });
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectModule],
  template: `
    <bit-select>
      <bit-option
        value="apple"
        label="Apple"
        [iconTile]="{ icon: 'bwi-star', variant: 'teal', emphasis: 'bold' }"
      ></bit-option>
      <bit-option value="pear" label="Pear" icon="bwi-key"></bit-option>
      <bit-option
        value="banana"
        label="Banana"
        icon="bwi-key"
        [iconTile]="{ icon: 'bwi-star' }"
      ></bit-option>
    </bit-select>
  `,
})
export class TestOptionsComponent {}

@Component({
  selector: "test-end-content",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectModule],
  template: `
    <bit-select>
      <bit-option value="plain" label="Plain"></bit-option>
      <bit-option value="badged" label="Badged">
        <span data-testid="end-content">Premium</span>
      </bit-option>
    </bit-select>
  `,
})
export class TestEndContentComponent {}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectModule],
  template: `<bit-select [disabled]="disabled()"></bit-select>`,
})
export class TestDisabledInputComponent {
  readonly disabled = signal(false);
}

describe("Select Component", () => {
  let fixture: ComponentFixture<TestFormComponent>;
  let select: SelectComponent<unknown>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestFormComponent],
      providers: [{ provide: I18nService, useValue: mock<I18nService>() }],
    }).compileComponents();
    fixture = TestBed.createComponent(TestFormComponent);
    fixture.detectChanges();

    select = fixture.debugElement.query(By.directive(SelectComponent)).componentInstance;
  });

  describe("initial state", () => {
    it("selected option should update when items input changes", () => {
      expect(select.selectedOption()?.value).toBeUndefined();

      select.items.set([
        { label: "Apple", value: "apple" },
        { label: "Pear", value: "pear" },
        { label: "Banana", value: "banana" },
      ]);

      expect(select.selectedOption()?.value).toBe("apple");
    });
  });

  describe("ID and label association", () => {
    it("labelForId targets the internal search input, not the component root element", () => {
      expect(select.formFieldControl.labelForId()).not.toBe(select.formFieldControl.id());
    });

    it("labelForId is derived from the component id with a '-search' suffix", () => {
      expect(select.formFieldControl.labelForId()).toBe(`${select.formFieldControl.id()}-search`);
    });

    it("describes the search input with the selected value", async () => {
      select.items.set([
        { label: "Apple", value: "apple" },
        { label: "Pear", value: "pear" },
      ]);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const input: HTMLInputElement = fixture.nativeElement.querySelector("input");
      const valueId = `${select.formFieldControl.id()}-value`;
      expect(input.getAttribute("aria-describedby")).toBe(valueId);
      expect(fixture.nativeElement.querySelector(`#${valueId}`).textContent).toBe("Apple");
    });

    it("omits the value from the description when nothing is selected", () => {
      const input: HTMLInputElement = fixture.nativeElement.querySelector("input");
      expect(input.getAttribute("aria-describedby")).toBe("");
    });
  });

  describe("disabled state", () => {
    /**
     * The host is OnPush, so nothing marks the select dirty on the consumer's behalf — these assert
     * that the control's disabled state propagates off the component's own signal writes.
     *
     * `ng-select` has no `disabled` input of its own: the binding reaches the inner `NgModel`,
     * which disables its control in a microtask, so the rendered state needs a flush to settle.
     */
    it("picks up the form control being disabled", async () => {
      expect(select.disabled()).toBe(false);

      fixture.componentInstance.form.controls.fruits.disable();
      await settle();

      expect(select.disabled()).toBe(true);
      expect(hostElement().getAttribute("disabled")).not.toBeNull();
      expect(ngSelectElement().classList).toContain("ng-select-disabled");
    });

    it("picks up the form control being re-enabled", async () => {
      fixture.componentInstance.form.controls.fruits.disable();
      await settle();

      fixture.componentInstance.form.controls.fruits.enable();
      await settle();

      expect(select.disabled()).toBe(false);
      expect(hostElement().getAttribute("disabled")).toBeNull();
      expect(ngSelectElement().classList).not.toContain("ng-select-disabled");
    });

    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    const hostElement = (): HTMLElement =>
      fixture.debugElement.query(By.directive(SelectComponent)).nativeElement;

    const ngSelectElement = (): HTMLElement => hostElement().querySelector("ng-select")!;
  });
});

describe("Select Component disabled by input", () => {
  let fixture: ComponentFixture<TestDisabledInputComponent>;
  let select: SelectComponent<unknown>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestDisabledInputComponent],
      providers: [{ provide: I18nService, useValue: mock<I18nService>() }],
    }).compileComponents();
    fixture = TestBed.createComponent(TestDisabledInputComponent);
    fixture.detectChanges();

    select = fixture.debugElement.query(By.directive(SelectComponent)).componentInstance;
  });

  it("is enabled by default", () => {
    expect(select.disabled()).toBe(false);
  });

  it("follows the disabled input", () => {
    fixture.componentInstance.disabled.set(true);
    fixture.detectChanges();

    expect(select.disabled()).toBe(true);
    expect(
      fixture.debugElement
        .query(By.directive(SelectComponent))
        .nativeElement.getAttribute("disabled"),
    ).not.toBeNull();
  });
});

describe("Select Component with bit-option children", () => {
  let select: SelectComponent<unknown>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestOptionsComponent],
      providers: [{ provide: I18nService, useValue: mock<I18nService>() }],
    }).compileComponents();
    const fixture = TestBed.createComponent(TestOptionsComponent);
    fixture.detectChanges();

    select = fixture.debugElement.query(By.directive(SelectComponent)).componentInstance;
  });

  it("maps the iconTile input onto the items it derives from bit-option", () => {
    // `endContent` is a TemplateRef, so compare every other field.
    const items = select.items()?.map(({ endContent, ...rest }) => rest);
    expect(items).toEqual([
      {
        label: "Apple",
        value: "apple",
        icon: undefined,
        iconTile: { icon: "bwi-star", variant: "teal", emphasis: "bold" },
        description: undefined,
        disabled: undefined,
      },
      {
        label: "Pear",
        value: "pear",
        icon: "bwi-key",
        iconTile: undefined,
        description: undefined,
        disabled: undefined,
      },
      {
        label: "Banana",
        value: "banana",
        icon: "bwi-key",
        iconTile: { icon: "bwi-star" },
        description: undefined,
        disabled: undefined,
      },
    ]);
  });
});

describe("Select Component option end content", () => {
  let fixture: ComponentFixture<TestEndContentComponent>;
  let select: SelectComponent<unknown>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestEndContentComponent],
      providers: [{ provide: I18nService, useValue: mock<I18nService>() }],
    }).compileComponents();
    fixture = TestBed.createComponent(TestEndContentComponent);
    fixture.detectChanges();
    select = fixture.debugElement.query(By.directive(SelectComponent)).componentInstance;
  });

  /** Opens the dropdown and returns the rendered option rows by label. */
  function openOptions(): Map<string, HTMLElement> {
    select.select().open();
    fixture.detectChanges();
    const rows = Array.from(
      document.querySelectorAll<HTMLElement>(".ng-dropdown-panel .ng-option"),
    );
    return new Map(rows.map((row) => [row.textContent?.replace("Premium", "").trim() ?? "", row]));
  }

  it("renders the content projected into bit-option at the end of that option's row", () => {
    const rows = openOptions();

    expect(rows.get("Badged")?.querySelector("[data-testid=end-content]")).not.toBeNull();
  });

  it("doesn't add anything to options without projected content", () => {
    const rows = openOptions();

    expect(rows.get("Plain")?.querySelector("[data-testid=end-content]")).toBeNull();
  });
});

describe("SelectComponent when the form reverts a change before the next render", () => {
  @Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [SelectModule, ReactiveFormsModule],
    template: `
      <bit-select [formControl]="ctrl">
        <bit-option value="apple" label="Apple"></bit-option>
        <bit-option value="pear" label="Pear"></bit-option>
      </bit-select>
    `,
  })
  class RevertHostComponent {
    readonly ctrl = new FormControl("apple", { nonNullable: true });
  }

  async function setup() {
    await TestBed.configureTestingModule({
      imports: [RevertHostComponent],
      providers: [{ provide: I18nService, useValue: mock<I18nService>() }],
    }).compileComponents();
    const fixture = TestBed.createComponent(RevertHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const ngSelect = fixture.debugElement.query(By.directive(NgSelectComponent))
      .componentInstance as NgSelectComponent;
    const shown = () => ngSelect.selectedItems.map((item) => item.label);
    const pick = async (label: string) => {
      ngSelect.select(ngSelect.itemsList.items.find((item) => item.label === label)!);
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { ctrl: fixture.componentInstance.ctrl, shown, pick };
  }

  it("shows the reverted option", async () => {
    const { ctrl, shown, pick } = await setup();
    expect(shown()).toEqual(["Apple"]);
    ctrl.valueChanges.subscribe(() => ctrl.setValue("apple", { emitEvent: false }));

    await pick("Pear");

    expect(ctrl.value).toBe("apple");
    expect(shown()).toEqual(["Apple"]);
  });

  it("still applies a change the form keeps", async () => {
    const { ctrl, shown, pick } = await setup();

    await pick("Pear");

    expect(ctrl.value).toBe("pear");
    expect(shown()).toEqual(["Pear"]);
  });
});
