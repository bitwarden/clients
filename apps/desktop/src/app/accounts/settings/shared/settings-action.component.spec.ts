import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";

import { SettingsActionComponent } from "./settings-action.component";

const SETTINGS = {
  declared: { id: "declared", labelKey: "declaredLabel", descriptionKey: "declaredDesc" },
  described: { id: "described", labelKey: "describedLabel", descriptionKey: "describedDesc" },
  overridden: { id: "overridden", labelKey: "overriddenLabel" },
  undescribed: { id: "undescribed", labelKey: "undescribedLabel" },
  hidden: { id: "hidden", labelKey: "hiddenLabel" },
} satisfies Record<string, SettingDeclaration>;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsActionComponent],
  template: `
    <app-settings-action #declared [setting]="settings.declared">
      <span slot="label-end">Label end</span>
      <button type="button" [attr.aria-describedby]="declared.describedBy()">Act</button>
    </app-settings-action>
    <app-settings-action [setting]="settings.described" [description]="description()" />
    <app-settings-action [setting]="settings.overridden" />
    <app-settings-action #undescribed [setting]="settings.undescribed">
      <button type="button" [attr.aria-describedby]="undescribed.describedBy()">Act</button>
    </app-settings-action>
    <app-settings-action [setting]="settings.hidden" />
  `,
})
class TestHostComponent {
  readonly settings = SETTINGS;
  readonly description = signal("Described by state");
}

describe("SettingsActionComponent", () => {
  let fixture: ComponentFixture<TestHostComponent>;

  beforeEach(async () => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [
        SettingsStateService,
        {
          provide: SETTINGS_STATE_PAGES,
          useValue: [
            {
              id: "general",
              sections: [
                {
                  id: "test",
                  headingKey: "testHeader",
                  component: class {},
                  settings: SETTINGS,
                  setup: () => ({
                    overridden: {
                      labelKey: signal("stateLabel"),
                      descriptionKey: signal("stateDesc"),
                    },
                    hidden: { visible: signal(false) },
                  }),
                },
              ],
            },
          ],
        },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
  });

  const query = <T extends Element>(selector: string): T =>
    fixture.nativeElement.querySelector(selector);
  const text = (selector: string) => query(selector).textContent!.trim();

  it("gives the element its setting's id and shows the label, content after it and the description", () => {
    expect(text("#setting-declared bit-label")).toBe("declaredLabelLabel end");
    expect(text("#setting-declared bit-hint")).toBe("declaredDesc");
  });

  it("describes the action with the label and description", () => {
    const describedBy = query("#setting-declared button").getAttribute("aria-describedby")!;

    expect(describedBy.split(" ").map((id) => text(`#${id}`))).toEqual([
      "declaredLabelLabel end",
      "declaredDesc",
    ]);
  });

  it("describes the action with the label alone when the setting has no description", () => {
    const describedBy = query("#setting-undescribed button").getAttribute("aria-describedby")!;

    expect(query("#setting-undescribed bit-hint")).toBeNull();
    expect(describedBy.split(" ").map((id) => text(`#${id}`))).toEqual(["undescribedLabel"]);
  });

  it("shows the description input in place of the declared description", () => {
    expect(text("#setting-described bit-hint")).toBe("Described by state");

    fixture.componentInstance.description.set("Updated");
    fixture.detectChanges();

    expect(text("#setting-described bit-hint")).toBe("Updated");
  });

  it("shows the label and description that the setting's overrides supply", () => {
    expect(text("#setting-overridden bit-label")).toBe("stateLabel");
    expect(text("#setting-overridden bit-hint")).toBe("stateDesc");
  });

  it("hides the setting while its overrides hide it", () => {
    expect(query("#setting-hidden").classList).toContain("tw-hidden");
    expect(query("#setting-declared").classList).not.toContain("tw-hidden");
  });
});
