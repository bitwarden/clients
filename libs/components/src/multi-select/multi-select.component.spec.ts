import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormControl, ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { NgSelectComponent } from "@ng-select/ng-select";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { SelectItemView } from "./models/select-item-view";
import { MultiSelectComponent } from "./multi-select.component";

const items: SelectItemView[] = [
  { id: "1", listName: "One", labelName: "One", icon: "bwi-family" },
  { id: "2", listName: "Two", labelName: "Two", icon: "bwi-family" },
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MultiSelectComponent],
  template: `<bit-multi-select [formControl]="ctrl" [baseItems]="items"></bit-multi-select>`,
})
class HostComponent {
  readonly items = items;
  readonly ctrl = new FormControl<SelectItemView[]>([items[0]], { nonNullable: true });
}

describe("MultiSelectComponent", () => {
  let fixture: ComponentFixture<HostComponent>;
  let ngSelect: NgSelectComponent;

  const shown = () => ngSelect.selectedItems.map((item) => item.label);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: I18nService, useValue: mock<I18nService>() }],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    ngSelect = fixture.debugElement.query(By.directive(NgSelectComponent)).componentInstance;
  });

  async function pick(label: string) {
    ngSelect.select(ngSelect.itemsList.items.find((item) => item.label === label)!);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it("shows the reverted selection when the form reverts a change before the next render", async () => {
    const ctrl = fixture.componentInstance.ctrl;
    const initial = ctrl.value;
    expect(shown()).toEqual(["One"]);
    ctrl.valueChanges.subscribe(() => ctrl.setValue(initial, { emitEvent: false }));

    await pick("Two");

    expect(ctrl.value).toEqual([items[0]]);
    expect(shown()).toEqual(["One"]);
  });

  it("applies a change the form keeps", async () => {
    await pick("Two");

    expect(fixture.componentInstance.ctrl.value).toEqual(items);
    expect(shown()).toEqual(["One", "Two"]);
  });
});
