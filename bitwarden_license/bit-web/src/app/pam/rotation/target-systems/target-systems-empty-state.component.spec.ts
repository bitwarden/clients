import { ComponentFixture, TestBed } from "@angular/core/testing";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import {
  TargetSystemsEmptyStateComponent,
  TargetSystemTemplateKey,
} from "./target-systems-empty-state.component";

describe("TargetSystemsEmptyStateComponent", () => {
  let fixture: ComponentFixture<TargetSystemsEmptyStateComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TargetSystemsEmptyStateComponent, NoopAnimationsModule],
      providers: [{ provide: I18nService, useValue: { t: (id: string) => id } }],
    }).compileComponents();

    fixture = TestBed.createComponent(TargetSystemsEmptyStateComponent);
    fixture.detectChanges();
  });

  const TEMPLATE_KEYS: TargetSystemTemplateKey[] = [
    "manual",
    "entra",
    "active-directory",
    "database",
    "host-local-admin",
    "custom-script",
  ];

  it("renders the hero create button and one button per template, in order", () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector("#target-systems-empty-state_button_create")).toBeTruthy();
    const ids = Array.from(
      el.querySelectorAll<HTMLButtonElement>("[id^='target-systems-empty-state_button_template-']"),
    ).map((button) => button.id);
    expect(ids).toEqual(
      TEMPLATE_KEYS.map((key) => `target-systems-empty-state_button_template-${key}`),
    );
  });

  it("gives each template button a test id ending in its key", () => {
    const el = fixture.nativeElement as HTMLElement;
    const testIds = Array.from(
      el.querySelectorAll<HTMLButtonElement>(
        "[data-testid^='target-systems-empty-state-template-button-']",
      ),
    ).map((button) => button.dataset.testid);
    expect(testIds).toEqual(
      TEMPLATE_KEYS.map((key) => `target-systems-empty-state-template-button-${key}`),
    );
  });

  it.each(["database", "host-local-admin"] as TargetSystemTemplateKey[])(
    "emits useTemplate with the %s key when its button is clicked",
    (key) => {
      const spy = jest.fn();
      fixture.componentInstance.useTemplate.subscribe(spy);
      (
        fixture.nativeElement.querySelector(
          `#target-systems-empty-state_button_template-${key}`,
        ) as HTMLButtonElement
      ).click();
      expect(spy).toHaveBeenCalledWith(key);
    },
  );

  it("emits useTemplate with the active-directory key, so the deep link is reachable from the UI", () => {
    const spy = jest.fn();
    fixture.componentInstance.useTemplate.subscribe(spy);
    (
      fixture.nativeElement.querySelector(
        "#target-systems-empty-state_button_template-active-directory",
      ) as HTMLButtonElement
    ).click();
    expect(spy).toHaveBeenCalledWith("active-directory");
  });

  it("emits create when the hero button is clicked", () => {
    const spy = jest.fn();
    fixture.componentInstance.create.subscribe(spy);
    (
      fixture.nativeElement.querySelector(
        "#target-systems-empty-state_button_create",
      ) as HTMLButtonElement
    ).click();
    expect(spy).toHaveBeenCalled();
  });

  it("emits useTemplate with the chosen key when a template button is clicked", () => {
    const spy = jest.fn();
    fixture.componentInstance.useTemplate.subscribe(spy);
    (
      fixture.nativeElement.querySelector(
        "#target-systems-empty-state_button_template-entra",
      ) as HTMLButtonElement
    ).click();
    expect(spy).toHaveBeenCalledWith("entra");
  });
});
