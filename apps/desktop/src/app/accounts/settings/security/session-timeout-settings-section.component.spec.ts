import { ChangeDetectionStrategy, Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";

import { SessionTimeoutSettingsComponent } from "@bitwarden/key-management-ui";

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

  it("renders the session timeout settings under the session timeout setting", () => {
    const fixture = TestBed.createComponent(SessionTimeoutSettingsSectionComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector("#setting-sessionTimeout bit-session-timeout-settings"),
    ).not.toBeNull();
  });
});
