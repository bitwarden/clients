// IntersectionObserver is not available in JSDOM; stub it so DialogComponent scroll detection doesn't throw.
Object.defineProperty(window, "IntersectionObserver", {
  writable: true,
  configurable: true,
  value: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
});

import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";

import { EmergencyAccessService } from "@bitwarden/angular/auth/emergency-access";
import { IconComponent } from "@bitwarden/angular/vault/components/icon.component";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { EmergencyAccessId, UserId } from "@bitwarden/common/types/guid";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { DIALOG_DATA, DialogRef, DialogService } from "@bitwarden/components";
import { EmergencyViewDialogComponent } from "@bitwarden/vault";

import { SettingsEmergencyAccessVaultDialogComponent } from "./settings-emergency-access-vault-dialog.component";

@Component({
  selector: "app-vault-icon",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class VaultIconStubComponent {
  readonly cipher = input<CipherView>();
}

const userId = "user-id" as UserId;
const emergencyAccessId = "ea-1" as EmergencyAccessId;

function cipher(id: string, name: string): CipherView {
  const view = new CipherView();
  view.id = id;
  view.name = name;
  return view;
}

describe("SettingsEmergencyAccessVaultDialogComponent", () => {
  let fixture: ComponentFixture<SettingsEmergencyAccessVaultDialogComponent>;
  let emergencyAccessService: MockProxy<EmergencyAccessService>;
  let dialogService: MockProxy<DialogService>;
  let logService: MockProxy<LogService>;

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);

  async function create() {
    fixture = TestBed.createComponent(SettingsEmergencyAccessVaultDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    emergencyAccessService = mock<EmergencyAccessService>();
    dialogService = mock<DialogService>();
    logService = mock<LogService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [SettingsEmergencyAccessVaultDialogComponent, NoopAnimationsModule],
      providers: [
        { provide: DIALOG_DATA, useValue: { emergencyAccessId, grantorName: "Grantor" } },
        { provide: DialogRef, useValue: mock<DialogRef>() },
        { provide: EmergencyAccessService, useValue: emergencyAccessService },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
      ],
    })
      .overrideComponent(SettingsEmergencyAccessVaultDialogComponent, {
        remove: { imports: [IconComponent] },
        add: { imports: [VaultIconStubComponent] },
      })
      .compileComponents();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("loads the grantor's items for the active user and lists them", async () => {
    emergencyAccessService.getViewOnlyCiphers.mockResolvedValue([
      cipher("c1", "Bank"),
      cipher("c2", "Email"),
    ]);
    await create();

    expect(emergencyAccessService.getViewOnlyCiphers).toHaveBeenCalledWith(
      emergencyAccessId,
      userId,
    );
    const items = fixture.nativeElement.querySelectorAll(
      "[data-testid='settings-emergency-access-vault-item']",
    );
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain("Bank");
  });

  it("opens the shared emergency view dialog for an item", async () => {
    const item = cipher("c1", "Bank");
    emergencyAccessService.getViewOnlyCiphers.mockResolvedValue([item]);
    const open = jest.spyOn(EmergencyViewDialogComponent, "open").mockReturnValue(undefined as any);
    await create();

    (query("#settings-emergency-access-vault_button_item-0") as HTMLButtonElement).click();

    // DialogModule provides its own DialogService to the standalone dialog, so only the
    // payload is asserted here.
    expect(open).toHaveBeenCalledWith(expect.anything(), { cipher: item, emergencyAccessId });
  });

  it("shows the empty state", async () => {
    emergencyAccessService.getViewOnlyCiphers.mockResolvedValue([]);
    await create();

    expect(query("[data-testid='settings-emergency-access-vault-empty']")).not.toBeNull();
  });

  it("shows an error when decrypting or loading fails", async () => {
    emergencyAccessService.getViewOnlyCiphers.mockRejectedValue(new Error("boom"));
    await create();

    expect(query("[data-testid='settings-emergency-access-vault-error']")).not.toBeNull();
    expect(logService.error).toHaveBeenCalled();
  });
});
