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

import { ComponentFixture, TestBed } from "@angular/core/testing";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { provideRouter, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DialogRef } from "@bitwarden/components";

import { PromptDataRecoveryComponent } from "./prompt-data-recovery.component";

describe("PromptDataRecoveryComponent", () => {
  let fixture: ComponentFixture<PromptDataRecoveryComponent>;
  let dialogRef: MockProxy<DialogRef<void>>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let environmentService: MockProxy<EnvironmentService>;
  let navigate: jest.SpyInstance;

  const setup = async (clientType: ClientType, webVaultUrl = "https://vault.bitwarden.com") => {
    dialogRef = mock<DialogRef<void>>();
    platformUtilsService = mock<PlatformUtilsService>();
    platformUtilsService.getClientType.mockReturnValue(clientType);
    environmentService = mock<EnvironmentService>();
    // Not a jest-mock-extended proxy: its auto-stubbed `then` makes `firstValueFrom` treat it as a
    // thenable that never resolves.
    environmentService.environment$ = of({ getWebVaultUrl: () => webVaultUrl } as Environment);
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [NoopAnimationsModule, PromptDataRecoveryComponent],
      providers: [
        { provide: DialogRef, useValue: dialogRef },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: EnvironmentService, useValue: environmentService },
        provideRouter([]),
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    navigate = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
    fixture = TestBed.createComponent(PromptDataRecoveryComponent);
    fixture.detectChanges();
  };

  const button = (id: string): HTMLButtonElement | null =>
    fixture.nativeElement.querySelector(`#prompt-data-recovery_button_${id}`);

  const clickPrimary = async (id: string) => {
    button(id)!.click();
    await fixture.whenStable();
  };

  describe("on web", () => {
    beforeEach(async () => {
      await setup(ClientType.Web);
    });

    it("shows the run diagnostics button", () => {
      expect(button("run-diagnostics")?.textContent?.trim()).toBe("runDiagnosticsAction");
      expect(button("open-web-app")).toBeNull();
    });

    it("navigates to the data recovery page and closes", async () => {
      await clickPrimary("run-diagnostics");

      expect(navigate).toHaveBeenCalledWith(["/settings/data-recovery"]);
      expect(platformUtilsService.launchUri).not.toHaveBeenCalled();
      expect(dialogRef.close).toHaveBeenCalled();
    });
  });

  describe.each([ClientType.Browser, ClientType.Desktop])("on %s", (clientType) => {
    it("shows the open web app button", async () => {
      await setup(clientType);

      expect(button("open-web-app")?.textContent?.trim()).toBe("openWebApp");
      expect(button("run-diagnostics")).toBeNull();
    });

    it("opens the data recovery page in the web vault and closes", async () => {
      await setup(clientType);

      await clickPrimary("open-web-app");

      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(
        "https://vault.bitwarden.com/#/settings/data-recovery",
      );
      expect(navigate).not.toHaveBeenCalled();
      expect(dialogRef.close).toHaveBeenCalled();
    });

    it("uses the web vault URL of a self-hosted environment", async () => {
      await setup(clientType, "https://bitwarden.example.com");

      await clickPrimary("open-web-app");

      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(
        "https://bitwarden.example.com/#/settings/data-recovery",
      );
    });
  });

  it("shows a later button that closes the dialog", async () => {
    await setup(ClientType.Web);

    expect(button("later")?.hasAttribute("bitdialogclose")).toBe(true);
  });
});
