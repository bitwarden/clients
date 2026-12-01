import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";

// bit-dialog uses browser observers not available in jsdom
global.ResizeObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));
global.IntersectionObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ProviderApiServiceAbstraction } from "@bitwarden/common/provider";
import { DIALOG_DATA, DialogRef, DialogService, ToastService } from "@bitwarden/components";

import {
  ManageClientNameDialogComponent,
  ManageClientNameDialogResultType,
} from "./manage-client-name-dialog.component";

describe("ManageClientNameDialogComponent", () => {
  const providerId = "provider-id";
  const organization = { id: "org-id", name: "Acme Inc", seats: 10 };

  let fixture: ComponentFixture<ManageClientNameDialogComponent>;
  let providerApiService: MockProxy<ProviderApiServiceAbstraction>;
  let dialogRef: MockProxy<DialogRef<ManageClientNameDialogResultType>>;
  let toastService: MockProxy<ToastService>;
  let i18nService: MockProxy<I18nService>;

  beforeEach(async () => {
    providerApiService = mock();
    dialogRef = mock();
    // A mock proxy answers every property with a (truthy) function; the dialog reads these as flags.
    Object.assign(dialogRef, { disableClose: false, isDrawer: false });
    toastService = mock();
    i18nService = mock();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [ManageClientNameDialogComponent],
      providers: [
        provideNoopAnimations(),
        { provide: DIALOG_DATA, useValue: { providerId, organization } },
        { provide: DialogRef, useValue: dialogRef },
        { provide: ProviderApiServiceAbstraction, useValue: providerApiService },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: i18nService },
      ],
    })
      // DialogModule provides its own DialogService inside the component's standalone injector,
      // which would shadow a module-level mock.
      .overrideProvider(DialogService, { useValue: mock<DialogService>() })
      .compileComponents();

    fixture = TestBed.createComponent(ManageClientNameDialogComponent);
    await settle();
  });

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const element = (): HTMLElement => fixture.nativeElement;
  const visibleText = () => element().textContent?.replace(/\s+/g, " ") ?? "";
  const nameInput = () =>
    rendered(
      element().querySelector<HTMLInputElement>("#manage-client-name-dialog_input_name"),
      "name input",
    );
  const saveButton = () =>
    rendered(
      element().querySelector<HTMLButtonElement>("#manage-client-name-dialog_button_save"),
      "save button",
    );
  const cancelButton = () =>
    rendered(
      element().querySelector<HTMLButtonElement>("#manage-client-name-dialog_button_cancel"),
      "cancel button",
    );

  function rendered<T>(value: T | null, what: string): T {
    if (value == null) {
      throw new Error(`${what} is not rendered`);
    }
    return value;
  }

  async function type(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event("input"));
    await settle();
  }

  async function click(button: HTMLButtonElement) {
    button.click();
    await settle();
  }

  it("shows the current organization name in the title and prefills the name field", () => {
    expect(visibleText()).toContain("updateName");
    expect(visibleText()).toContain("Acme Inc");
    expect(nameInput().value).toBe("Acme Inc");
  });

  it("asks for a name and does not save when the name is cleared", async () => {
    await type(nameInput(), "");

    await click(saveButton());

    expect(visibleText()).toContain("inputRequired");
    expect(providerApiService.updateProviderOrganization).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it("saves the new name, shows the success toast and closes with submitted", async () => {
    await type(nameInput(), "Acme Renamed");

    await click(saveButton());

    expect(providerApiService.updateProviderOrganization).toHaveBeenCalledWith(
      providerId,
      organization.id,
      expect.objectContaining({ name: "Acme Renamed", assignedSeats: organization.seats }),
    );
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "updatedOrganizationName" }),
    );
    expect(dialogRef.close).toHaveBeenCalledWith(ManageClientNameDialogResultType.Submitted);
  });

  it("keeps the dialog open without a success toast when saving fails", async () => {
    providerApiService.updateProviderOrganization.mockRejectedValue(new Error("save failed"));
    await type(nameInput(), "Acme Renamed");

    await click(saveButton());

    expect(toastService.showToast).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it("closes without saving when the user cancels", async () => {
    await type(nameInput(), "Acme Renamed");

    await click(cancelButton());

    expect(providerApiService.updateProviderOrganization).not.toHaveBeenCalled();
    expect(dialogRef.close).toHaveBeenCalledWith(ManageClientNameDialogResultType.Closed);
  });
});
