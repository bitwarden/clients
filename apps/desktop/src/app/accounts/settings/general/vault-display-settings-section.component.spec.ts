import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { settingsRowId } from "../definitions/setting-definition";
import {
  SETTINGS_SEARCH_SECTIONS,
  SettingsStateService,
} from "../definitions/settings-state.service";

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
        SettingsStateService,
        { provide: SETTINGS_SEARCH_SECTIONS, useValue: [] },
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

  it("refreshes the vault after saving favicons", async () => {
    await render();

    component["form"].controls.enableFavicons.setValue(true);
    await component["saveFavicons"]();

    expect(domainSettingsService.setShowFavicons).toHaveBeenCalledWith(true);
    expect(messagingService.send).toHaveBeenCalledWith("refreshCiphers");
  });

  it("loads the stored quick copy actions setting", async () => {
    vaultCopyButtonsService.showQuickCopyActions$ = of(true);

    await render();

    expect(component["form"].controls.showQuickCopyActions.value).toBe(true);
  });

  it("saves quick copy actions", async () => {
    await render();

    component["form"].controls.showQuickCopyActions.setValue(true);
    await component["saveQuickCopyActions"]();

    expect(vaultCopyButtonsService.setShowQuickCopyActions).toHaveBeenCalledWith(true);
  });
});
