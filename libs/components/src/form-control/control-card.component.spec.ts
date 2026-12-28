import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";

import { ControlCardComponent } from "./control-card.component";
import { FormControlModule } from "./form-control.module";

describe("ControlCardComponent", () => {
  @Component({
    selector: "test-host",
    imports: [FormControlModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
      <bit-control-card
        icon="bwi-refresh"
        labelId="card-label"
        [labelFor]="labelFor()"
        [checkable]="checkable()"
        [disabled]="disabled()"
      >
        <bit-label>Sync vault</bit-label>
        <bit-hint>Last sync: today</bit-hint>
        <button type="button">Sync now</button>
        <input id="card-input" type="checkbox" />
      </bit-control-card>
    `,
  })
  class TestHostComponent {
    readonly labelFor = signal<string | undefined>(undefined);
    readonly checkable = signal(false);
    readonly disabled = signal(false);
  }

  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;

  const query = <T extends Element>(selector: string): T =>
    fixture.nativeElement.querySelector(selector);
  const card = () => query<HTMLElement>("bit-control-card");
  const labels = (): HTMLLabelElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll("label"));

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [TestHostComponent] }).compileComponents();
    fixture = TestBed.createComponent(TestHostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("draws the card frame on its host", () => {
    expect(card().classList).toContain("tw-relative");
    expect(card().classList).toContain("tw-border");
    expect(card().classList).toContain("tw-rounded-xl");
  });

  it("shows the label and hint, with the label in an element that has the label id", () => {
    expect(query("#card-label").textContent).toContain("Sync vault");
    expect(query("bit-hint").textContent).toContain("Last sync: today");
    expect(labels()).toHaveLength(0);
  });

  it("describes an action by the label and hint", () => {
    const describedBy = fixture.debugElement
      .query((el) => el.componentInstance instanceof ControlCardComponent)
      .componentInstance.describedBy();

    expect(describedBy).toBe(`card-label ${query("bit-hint").id}`);
  });

  it("leaves trailing content clickable", () => {
    expect(query("button").closest(".tw-pointer-events-none")).toBeNull();
  });

  it("renders the label as a label for the control when given labelFor", () => {
    host.labelFor.set("card-input");
    fixture.detectChanges();

    expect(labels()).toHaveLength(1);
    expect(labels()[0].htmlFor).toBe("card-input");
    expect(labels()[0].id).toBe("card-label");
  });

  describe("when checkable", () => {
    beforeEach(() => {
      host.labelFor.set("card-input");
      host.checkable.set(true);
      fixture.detectChanges();
    });

    it("covers the card with a label for the control, labelled by the card's label", () => {
      expect(labels()).toHaveLength(1);
      expect(labels()[0].htmlFor).toBe("card-input");
      expect(labels()[0].getAttribute("aria-labelledby")).toBe("card-label");
      expect(labels()[0].classList).toContain("tw-inset-0");
      expect(query("#card-label").tagName).toBe("SPAN");
    });

    it("adds the hover and checked styles only while enabled", () => {
      expect(card().className).toContain("has-[input:checked]:tw-bg-bg-brand-softer");

      host.disabled.set(true);
      fixture.detectChanges();

      expect(card().className).not.toContain("has-[input:checked]:tw-bg-bg-brand-softer");
    });
  });

  it("shows the text as inactive when disabled", () => {
    host.disabled.set(true);
    fixture.detectChanges();

    expect(query("#card-label").parentElement!.classList).toContain("tw-text-fg-inactive");
  });
});
