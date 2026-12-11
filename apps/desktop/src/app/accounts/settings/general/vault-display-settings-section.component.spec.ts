import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { settingsRowId } from "../definitions/setting-definition";

import { GENERAL_SETTINGS_SECTIONS } from "./general-settings.sections";
import { VaultDisplaySettingsSectionComponent } from "./vault-display-settings-section.component";

describe("VaultDisplaySettingsSectionComponent", () => {
  let component: VaultDisplaySettingsSectionComponent;
  let fixture: ComponentFixture<VaultDisplaySettingsSectionComponent>;

  let domainSettingsService: MockProxy<DomainSettingsService>;
  let messagingService: MockProxy<MessagingService>;
  let vaultCopyButtonsService: MockProxy<VaultCopyButtonsService>;

  beforeEach(async () => {
    domainSettingsService = mock<DomainSettingsService>();
    messagingService = mock<MessagingService>();
    vaultCopyButtonsService = mock<VaultCopyButtonsService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    domainSettingsService.showFavicons$ = of(false);
    vaultCopyButtonsService.showQuickCopyActions$ = of(false);

    await TestBed.configureTestingModule({
      imports: [VaultDisplaySettingsSectionComponent],
      providers: [
        { provide: DomainSettingsService, useValue: domainSettingsService },
        { provide: I18nService, useValue: i18nService },
        { provide: MessagingService, useValue: messagingService },
        { provide: VaultCopyButtonsService, useValue: vaultCopyButtonsService },
      ],
    }).compileComponents();
  });

  /** Creates the component after the stored settings are mocked, and waits for it to read them. */
  async function render() {
    fixture = TestBed.createComponent(VaultDisplaySettingsSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it("renders a row for every setting its section declares", async () => {
    await render();
    const section = GENERAL_SETTINGS_SECTIONS.find(
      (s) => s.component === VaultDisplaySettingsSectionComponent,
    )!;

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(fixture.nativeElement.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });

  it("runs the favicon save handler once, after the form value has changed", async () => {
    await render();

    const seen: unknown[] = [];
    const saveSpy = jest.spyOn(component as any, "saveFavicons").mockImplementation(async () => {
      seen.push((component as any).form.value.enableFavicons);
    });

    const input: HTMLInputElement = fixture.nativeElement.querySelector(
      "app-settings-switch-row[formControlName='enableFavicons'] input[role='switch']",
    );
    const before = input.checked;
    input.click();
    fixture.detectChanges();

    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([!before]);
  });

  it("refreshes the vault after saving favicons", async () => {
    await render();

    component["form"].controls.enableFavicons.setValue(true);
    await component["saveFavicons"]();

    expect(domainSettingsService.setShowFavicons).toHaveBeenCalledWith(true);
    expect(messagingService.send).toHaveBeenCalledWith("refreshCiphers");
  });

  describe("switch state text", () => {
    const stateTexts = (): string[] =>
      Array.from(
        fixture.nativeElement.querySelectorAll(
          "#settings-row-showQuickCopyActions [data-testid='settings-switch-state']",
        ) as NodeListOf<HTMLElement>,
      ).map((el) => el.textContent!.trim());

    test.each([
      [true, "turnedOn"],
      [false, "turnedOff"],
    ])("shows the visible state text for a control set to %s", async (stored, text) => {
      vaultCopyButtonsService.showQuickCopyActions$ = of(stored);

      await render();

      expect(stateTexts()).toEqual([text]);
    });

    it("updates the state text when the control value changes", async () => {
      vaultCopyButtonsService.showQuickCopyActions$ = of(false);
      await render();
      expect(stateTexts()).toEqual(["turnedOff"]);

      component["form"].controls.showQuickCopyActions.setValue(true);
      fixture.detectChanges();

      expect(stateTexts()).toEqual(["turnedOn"]);
    });
  });

  describe("quick copy actions", () => {
    it("renders the quick copy actions checkbox", async () => {
      await render();

      const showQuickCopyActionsInput: HTMLElement | null = fixture.nativeElement.querySelector(
        "app-settings-switch-row[formControlName='showQuickCopyActions']",
      );
      expect(showQuickCopyActionsInput).not.toBeNull();
      expect(
        showQuickCopyActionsInput!.querySelector("input[type='checkbox'][role='switch']"),
      ).not.toBeNull();
    });

    test.each([true, false])(
      "initializes the form control from the stored setting when it is %s",
      async (stored) => {
        vaultCopyButtonsService.showQuickCopyActions$ = of(stored);

        await render();

        expect(component["form"].controls.showQuickCopyActions.value).toBe(stored);
      },
    );

    test.each([true, false])("saves the new value when set to %s", async (value) => {
      await render();

      component["form"].controls.showQuickCopyActions.setValue(value);
      await component["saveQuickCopyActions"]();

      expect(vaultCopyButtonsService.setShowQuickCopyActions).toHaveBeenLastCalledWith(value);
    });
  });
});
