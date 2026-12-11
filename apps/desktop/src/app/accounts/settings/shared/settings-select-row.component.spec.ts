import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormControl, FormGroup, ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { NgSelectComponent } from "@ng-select/ng-select";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Option } from "@bitwarden/components";

import { SettingsSelectRowComponent } from "./settings-select-row.component";

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, SettingsSelectRowComponent],
  template: `
    <form [formGroup]="form">
      <app-settings-select-row
        formControlName="fruit"
        label="Fruit"
        description="Pick one"
        [items]="items"
      />
    </form>
  `,
})
class TestHostComponent {
  readonly items: Option<string>[] = [
    { label: "Apple", value: "apple" },
    { label: "Pear", value: "pear" },
  ];
  readonly form = new FormGroup({ fruit: new FormControl<string | null>("apple") });
}

describe("SettingsSelectRowComponent", () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [{ provide: I18nService, useValue: mock<I18nService>() }],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    host = fixture.componentInstance;
    await settle();
  });

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const selectedLabel = () =>
    fixture.nativeElement.querySelector("[data-testid='bit-select-value']")?.textContent.trim();

  it("shows the bound value without reporting it back as a change", async () => {
    const changes: (string | null)[] = [];
    host.form.controls.fruit.valueChanges.subscribe((value) => changes.push(value));

    host.form.controls.fruit.setValue("pear");
    await settle();

    expect(selectedLabel()).toBe("Pear");
    expect(changes).toEqual(["pear"]);
  });

  it("updates the bound control when the user selects an item", async () => {
    const ngSelect: NgSelectComponent = fixture.debugElement.query(
      By.directive(NgSelectComponent),
    ).componentInstance;

    ngSelect.select(ngSelect.itemsList.items.find((item) => item.label === "Pear")!);
    await settle();

    expect(host.form.controls.fruit.value).toBe("pear");
  });

  it("disables the select with the bound control", async () => {
    host.form.controls.fruit.disable();
    await settle();

    expect(
      fixture.nativeElement.querySelector("bit-select").getAttribute("disabled"),
    ).not.toBeNull();
  });
});
