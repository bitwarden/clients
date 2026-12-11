import { ChangeDetectionStrategy, Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";

import { SessionTimeoutSettingsComponent } from "@bitwarden/key-management-ui";

import { SECURITY_SETTINGS_SECTIONS } from "./security-settings.sections";
import { SessionTimeoutSettingsSectionComponent } from "./session-timeout-settings-section.component";

@Component({
  selector: "bit-session-timeout-settings",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockSessionTimeoutSettingsComponent {}

describe("SessionTimeoutSettingsSectionComponent", () => {
  beforeEach(() => {
    TestBed.overrideComponent(SessionTimeoutSettingsSectionComponent, {
      remove: { imports: [SessionTimeoutSettingsComponent] },
      add: { imports: [MockSessionTimeoutSettingsComponent] },
    });
  });

  it("renders a row for every setting its section declares", () => {
    const section = SECURITY_SETTINGS_SECTIONS.find(
      (s) => s.component === SessionTimeoutSettingsSectionComponent,
    )!;
    const fixture = TestBed.createComponent(SessionTimeoutSettingsSectionComponent);
    fixture.detectChanges();

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(fixture.nativeElement.querySelector(`#settings-row-${setting.id}`)).not.toBeNull();
    }
    expect(
      fixture.nativeElement.querySelector(
        "#settings-row-sessionTimeout bit-session-timeout-settings",
      ),
    ).not.toBeNull();
  });
});
