import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { settingsRowId } from "../definitions/setting-definition";
import {
  SETTINGS_SEARCH_ENTRIES,
  SettingsStateService,
} from "../definitions/settings-state.service";
import { collectSettingsSearch } from "../search/settings-search.registry";

import { GENERAL_SETTINGS_SECTIONS } from "./general-settings.sections";
import {
  VAULT_DISPLAY_SETTINGS,
  VaultDisplaySettingsSectionComponent,
} from "./vault-display-settings-section.component";

describe("VaultDisplaySettingsSectionComponent", () => {
  const section = GENERAL_SETTINGS_SECTIONS.find(
    (s) => s.component === VaultDisplaySettingsSectionComponent,
  )!;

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
        {
          provide: SETTINGS_SEARCH_ENTRIES,
          useValue: collectSettingsSearch([{ id: "general", sections: [section] }]),
        },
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

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(fixture.nativeElement.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });

  it("labels each row with its setting's text", async () => {
    await render();

    const row = fixture.nativeElement.querySelector(
      `#${settingsRowId(VAULT_DISPLAY_SETTINGS.showFavicons.id)}`,
    );
    expect(row.querySelector("bit-label").textContent).toContain(
      VAULT_DISPLAY_SETTINGS.showFavicons.labelKey,
    );
    expect(row.querySelector("bit-hint").textContent).toContain(
      VAULT_DISPLAY_SETTINGS.showFavicons.descriptionKey,
    );
  });

  it("does not save the stored values it loads", async () => {
    domainSettingsService.showFavicons$ = of(true);
    vaultCopyButtonsService.showQuickCopyActions$ = of(true);

    await render();

    expect(domainSettingsService.setShowFavicons).not.toHaveBeenCalled();
    expect(vaultCopyButtonsService.setShowQuickCopyActions).not.toHaveBeenCalled();
  });

  it("saves favicons and refreshes the vault when the switch changes", async () => {
    await render();

    component["form"].controls.showFavicons.setValue(true);
    await fixture.whenStable();

    expect(domainSettingsService.setShowFavicons).toHaveBeenCalledWith(true);
    expect(messagingService.send).toHaveBeenCalledWith("refreshCiphers");
  });

  it("loads the stored quick copy actions setting", async () => {
    vaultCopyButtonsService.showQuickCopyActions$ = of(true);

    await render();

    expect(component["form"].controls.showQuickCopyActions.value).toBe(true);
  });

  it("saves quick copy actions when the switch changes", async () => {
    await render();

    component["form"].controls.showQuickCopyActions.setValue(true);
    await fixture.whenStable();

    expect(vaultCopyButtonsService.setShowQuickCopyActions).toHaveBeenCalledWith(true);
  });
});
