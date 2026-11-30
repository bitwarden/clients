import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { SettingsTwoFactorProvidersComponent } from "./settings-two-factor-providers.component";

describe("SettingsTwoFactorProvidersComponent", () => {
  let fixture: ComponentFixture<SettingsTwoFactorProvidersComponent>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);

  beforeEach(async () => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    platformUtilsService = mock<PlatformUtilsService>();
    const environmentService = mock<EnvironmentService>();
    (environmentService as any).environment$ = of({
      getWebVaultUrl: () => "https://vault.example",
    });

    await TestBed.configureTestingModule({
      imports: [SettingsTwoFactorProvidersComponent],
      providers: [
        { provide: I18nService, useValue: i18nService },
        { provide: EnvironmentService, useValue: environmentService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsTwoFactorProvidersComponent);
    fixture.detectChanges();
  });

  it("shows the web vault note", () => {
    expect(query("[data-testid='settings-two-factor-web-only']")?.textContent).toContain(
      "twoStepLoginWebVaultOnlyVfo1",
    );
  });

  it("opens the web vault two-step login page", async () => {
    query("#settings-two-factor_button_open-web-vault")!.click();
    await fixture.whenStable();

    expect(platformUtilsService.launchUri).toHaveBeenCalledWith(
      "https://vault.example/#/settings/security/two-factor",
    );
  });
});
