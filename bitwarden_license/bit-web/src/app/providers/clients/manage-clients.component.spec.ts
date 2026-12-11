import { OverlayContainer } from "@angular/cdk/overlay";
import { ChangeDetectionStrategy, Component, ElementRef } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute, Params } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { Observable, of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions";
import { PlanResponse } from "@bitwarden/common/billing/models/response/plan.response";
import { ListResponse } from "@bitwarden/common/models/response/list.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import {
  Provider,
  ProviderApiServiceAbstraction,
  ProviderOrganizationOrganizationDetailsResponse,
  ProviderService,
  ProviderUserType,
} from "@bitwarden/common/provider";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DialogService, ScrollLayoutService, ToastService } from "@bitwarden/components";
import { ProviderType } from "@bitwarden/sdk-internal";
import { BillingNotificationService } from "@bitwarden/web-vault/app/billing/services/billing-notification.service";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";

import { WebProviderService } from "../services/web-provider.service";

import {
  AddExistingOrganizationDialogComponent,
  AddExistingOrganizationDialogResultType,
} from "./add-existing-organization-dialog.component";
import {
  CreateClientDialogComponent,
  CreateClientDialogResultType,
} from "./create-client-dialog.component";
import {
  ManageClientNameDialogComponent,
  ManageClientNameDialogResultType,
} from "./manage-client-name-dialog.component";
import {
  ManageClientSubscriptionDialogComponent,
  ManageClientSubscriptionDialogResultType,
} from "./manage-client-subscription-dialog.component";
import { ManageClientsComponent } from "./manage-clients.component";

// The real header pulls in the account menu and product switcher, which these tests don't cover.
@Component({
  selector: "app-header",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-content />`,
})
class StubHeaderComponent {}

type ClientFixture = { id: string; organizationName: string; seats?: number };

const acme: ClientFixture = { id: "client-acme", organizationName: "Acme Inc", seats: 10 };
const umbrella: ClientFixture = { id: "client-umbrella", organizationName: "Umbrella Corp" };

const clientsResponse = (clients: ClientFixture[]) =>
  new ListResponse(
    {
      Data: clients.map(({ id, organizationName, seats }) => ({
        Id: id,
        OrganizationId: `${id}-org`,
        OrganizationName: organizationName,
        Seats: seats,
        Plan: "Teams (Monthly)",
      })),
    },
    ProviderOrganizationOrganizationDetailsResponse,
  );

const closedWith = (result?: unknown) => ({ closed: of(result) }) as unknown as DialogRef;

describe("ManageClientsComponent", () => {
  const providerId = "provider-id";
  const userId = "user-id" as UserId;
  const plansResponse = new ListResponse({ Data: [{ Name: "Teams (Monthly)" }] }, PlanResponse);
  const plans = plansResponse.data;

  let fixture: ComponentFixture<ManageClientsComponent>;
  let providerApiService: MockProxy<ProviderApiServiceAbstraction>;
  let billingApiService: MockProxy<BillingApiServiceAbstraction>;
  let providerService: MockProxy<ProviderService>;
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let validationService: MockProxy<ValidationService>;
  let webProviderService: MockProxy<WebProviderService>;
  let billingNotificationService: MockProxy<BillingNotificationService>;
  let i18nService: MockProxy<I18nService>;
  // providerId reaches this child route through the app's paramsInheritanceStrategy: "always".
  let route: { params: Observable<Params>; queryParams: Observable<Params> };

  function provider(overrides: Partial<Provider> = {}): Provider {
    return {
      id: providerId,
      name: "Acme MSP",
      enabled: true,
      type: ProviderUserType.ProviderAdmin,
      providerType: ProviderType.Msp,
      ...overrides,
    } as Provider;
  }

  beforeEach(() => {
    providerApiService = mock();
    billingApiService = mock();
    providerService = mock();
    dialogService = mock();
    toastService = mock();
    validationService = mock();
    webProviderService = mock();
    billingNotificationService = mock();
    i18nService = mock();
    route = { params: of({ providerId }), queryParams: of({}) };

    // Assertions use the i18n key, so no English text is assumed.
    i18nService.t.mockImplementation((key: string, ...params: (string | number | undefined)[]) =>
      [key, ...params].filter((p) => p != null).join(" "),
    );
    billingApiService.getPlans.mockResolvedValue(plansResponse);
    dialogService.open.mockReturnValue(closedWith());
    dialogService.openSimpleDialog.mockResolvedValue(true);
  });

  // whenStable() also waits out the 200 ms search debounce, so these tests need no fake timers.
  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  // Pass a response (or a pending promise for one) when the test needs to control the load.
  async function render({
    clients = [],
    activeProvider = provider(),
    queryParams = {},
  }: {
    clients?:
      ClientFixture[] | Promise<ListResponse<ProviderOrganizationOrganizationDetailsResponse>>;
    activeProvider?: Provider;
    queryParams?: Params;
  } = {}) {
    route.queryParams = of(queryParams);
    providerService.get$.mockReturnValue(of(activeProvider));
    providerApiService.getProviderOrganizations.mockReturnValue(
      Array.isArray(clients) ? Promise.resolve(clientsResponse(clients)) : clients,
    );

    await TestBed.configureTestingModule({
      imports: [ManageClientsComponent],
      providers: [
        { provide: ActivatedRoute, useValue: route },
        { provide: ProviderApiServiceAbstraction, useValue: providerApiService },
        { provide: BillingApiServiceAbstraction, useValue: billingApiService },
        { provide: ProviderService, useValue: providerService },
        { provide: DialogService, useValue: dialogService },
        { provide: ToastService, useValue: toastService },
        { provide: ValidationService, useValue: validationService },
        { provide: WebProviderService, useValue: webProviderService },
        { provide: BillingNotificationService, useValue: billingNotificationService },
        { provide: I18nService, useValue: i18nService },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
      ],
    })
      .overrideComponent(ManageClientsComponent, {
        remove: { imports: [HeaderModule] },
        add: { imports: [StubHeaderComponent] },
      })
      // DialogModule (via SharedOrganizationModule) registers the real DialogService over the mock above.
      .overrideProvider(DialogService, { useValue: dialogService })
      .compileComponents();

    // The virtual scroll area looks for the layout's scroll host; without one it logs an error.
    TestBed.inject(ScrollLayoutService).scrollableRef.set(
      new ElementRef(document.createElement("div")),
    );

    fixture = TestBed.createComponent(ManageClientsComponent);
    await settle();
  }

  const element = (): HTMLElement => fixture.nativeElement;
  const loadingIndicator = () => element().querySelector(".bwi-spinner");
  const clientTable = () => element().querySelector("bit-table-scroll");
  const emptyState = () => element().querySelector("app-no-clients");
  const emptyStateAddButton = () =>
    element().querySelector<HTMLAnchorElement>("#no-clients_button_add-organization");
  const columnHeaders = () =>
    Array.from(element().querySelectorAll("th")).map((th) => th.textContent?.trim());

  const addButton = () => element().querySelector<HTMLButtonElement>("#manage-clients_button_add");

  // A real input event marks the component dirty the way a keystroke does in the app.
  function typeInSearch(value: string) {
    const input = element().querySelector<HTMLInputElement>("bit-search input");
    if (input == null) {
      throw new Error("the search input is not rendered");
    }
    input.value = value;
    input.dispatchEvent(new Event("input"));
  }

  // The menu's items live in the overlay once its trigger is clicked.
  function openAddMenu() {
    const trigger = addButton();
    if (trigger == null) {
      throw new Error("the add menu trigger is not rendered");
    }
    trigger.click();
    fixture.detectChanges();
    return Array.from(
      TestBed.inject(OverlayContainer).getContainerElement().querySelectorAll("button"),
    );
  }

  const labelOf = (item: HTMLElement) => item.textContent?.replace(/\s+/g, " ").trim();

  function chooseFromAddMenu(label: string) {
    const item = openAddMenu().find((candidate) => labelOf(candidate) === label);
    if (item == null) {
      throw new Error(`the "${label}" menu item is not offered`);
    }
    item.click();
  }

  const loadedClient = (index = 0) => fixture.componentInstance["dataSource"].data[index];

  describe("loading the list", () => {
    it("shows the loading indicator until the clients have loaded", async () => {
      let resolveClients!: (
        response: ListResponse<ProviderOrganizationOrganizationDetailsResponse>,
      ) => void;
      await render({ clients: new Promise((resolve) => (resolveClients = resolve)) });

      expect(loadingIndicator()).not.toBeNull();
      expect(clientTable()).toBeNull();

      resolveClients(clientsResponse([acme]));
      await settle();

      expect(loadingIndicator()).toBeNull();
      expect(clientTable()).not.toBeNull();
    });

    it("shows the client table with the client column once loaded", async () => {
      await render({ clients: [acme, umbrella] });

      expect(columnHeaders()).toContain("client");
      expect(emptyState()).toBeNull();
    });

    it("shows the empty state when the provider has no clients", async () => {
      await render({ clients: [] });

      expect(emptyState()).not.toBeNull();
    });

    it("uses the business unit labels for a business unit provider", async () => {
      await render({
        clients: [acme],
        activeProvider: provider({ providerType: ProviderType.BusinessUnit }),
      });

      expect(element().querySelector("app-header")?.getAttribute("title")).toBe("businessUnits");
      expect(columnHeaders()).toContain("businessUnit");
      expect(openAddMenu().map(labelOf)).toContain("newBusinessUnit");
    });

    it("reports a load error through the billing notification service", async () => {
      const error = new Error("load failed");
      await render({ clients: Promise.reject(error) });

      expect(billingNotificationService.handleError).toHaveBeenCalledWith(error);
    });
  });

  describe("searching the list", () => {
    it("applies the search from the ?search= query parameter on the first render", async () => {
      await render({ clients: [acme, umbrella], queryParams: { search: "umbrella" } });

      expect(fixture.componentInstance["searchControl"].value).toBe("umbrella");
    });

    it("filters the clients by organization name, ignoring case, after the debounce", async () => {
      await render({ clients: [acme, umbrella] });

      typeInSearch("UMBRELLA");
      await settle();

      const filter = fixture.componentInstance["dataSource"].filter as (
        client: ProviderOrganizationOrganizationDetailsResponse,
      ) => boolean;
      expect(filter(loadedClient(0))).toBe(false);
      expect(filter(loadedClient(1))).toBe(true);
    });

    it("applies the ?search= filter on the first render without typing, so an event log link lands on the client", async () => {
      await render({ clients: [acme, umbrella], queryParams: { search: "client-umb" } });

      const filter = fixture.componentInstance["dataSource"].filter as (
        client: ProviderOrganizationOrganizationDetailsResponse,
      ) => boolean;
      expect(filter(loadedClient(0))).toBe(false);
      expect(filter(loadedClient(1))).toBe(true);
    });

    it("filters the clients by id too, so the event log's short id link lands on the client", async () => {
      await render({ clients: [acme, umbrella] });

      typeInSearch("client-umb");
      await settle();

      const filter = fixture.componentInstance["dataSource"].filter as (
        client: ProviderOrganizationOrganizationDetailsResponse,
      ) => boolean;
      expect(filter(loadedClient(0))).toBe(false);
      expect(filter(loadedClient(1))).toBe(true);
    });
  });

  describe("the add menu and the empty state", () => {
    it("shows the add menu and the empty state button to a provider admin", async () => {
      await render({ clients: [] });

      expect(addButton()).not.toBeNull();
      expect(emptyStateAddButton()).not.toBeNull();
    });

    it("hides the add menu and the empty state button from a service user", async () => {
      await render({
        clients: [],
        activeProvider: provider({ type: ProviderUserType.ServiceUser }),
      });

      expect(addButton()).toBeNull();
      expect(emptyStateAddButton()).toBeNull();
    });

    it("disables the add menu and the empty state button while the provider is suspended", async () => {
      await render({ clients: [], activeProvider: provider({ enabled: false }) });

      expect(addButton()?.getAttribute("aria-disabled")).toBe("true");
      expect(emptyStateAddButton()?.getAttribute("aria-disabled")).toBe("true");
    });
  });

  describe("dialogs", () => {
    it("opens the create client dialog from the add menu with the provider id and plans", async () => {
      await render({ clients: [acme] });

      chooseFromAddMenu("newClient");
      await settle();

      expect(dialogService.open).toHaveBeenCalledWith(
        CreateClientDialogComponent,
        expect.objectContaining({ data: { providerId, plans } }),
      );
    });

    it("reloads the list and hides the empty state after the create client dialog submits", async () => {
      await render({ clients: [] });
      expect(emptyState()).not.toBeNull();
      dialogService.open.mockReturnValue(closedWith(CreateClientDialogResultType.Submitted));
      providerApiService.getProviderOrganizations.mockResolvedValue(clientsResponse([acme]));

      await fixture.componentInstance.createClient();
      await settle();

      expect(providerApiService.getProviderOrganizations).toHaveBeenCalledTimes(2);
      expect(emptyState()).toBeNull();
    });

    it("does not reload the list when the create client dialog is closed", async () => {
      await render({ clients: [acme] });
      dialogService.open.mockReturnValue(closedWith(CreateClientDialogResultType.Closed));

      await fixture.componentInstance.createClient();

      expect(providerApiService.getProviderOrganizations).toHaveBeenCalledTimes(1);
    });

    it("does not reload the list when the add existing organization dialog is closed", async () => {
      await render({ clients: [acme] });
      dialogService.open.mockReturnValue(
        closedWith(AddExistingOrganizationDialogResultType.Closed),
      );

      await fixture.componentInstance.addExistingOrganization();

      expect(providerApiService.getProviderOrganizations).toHaveBeenCalledTimes(1);
    });

    it("does not reload the list when the manage client name dialog is closed", async () => {
      await render({ clients: [acme] });
      dialogService.open.mockReturnValue(closedWith(ManageClientNameDialogResultType.Closed));

      await fixture.componentInstance.manageClientName(loadedClient());

      expect(providerApiService.getProviderOrganizations).toHaveBeenCalledTimes(1);
    });

    it("does not reload the list when the manage client subscription dialog is closed", async () => {
      await render({ clients: [acme] });
      dialogService.open.mockReturnValue(
        closedWith(ManageClientSubscriptionDialogResultType.Closed),
      );

      await fixture.componentInstance.manageClientSubscription(loadedClient());

      expect(providerApiService.getProviderOrganizations).toHaveBeenCalledTimes(1);
    });

    it("opens the add existing organization dialog from the add menu with the provider and reloads after it submits", async () => {
      const activeProvider = provider();
      await render({ clients: [acme], activeProvider });
      dialogService.open.mockReturnValue(
        closedWith(AddExistingOrganizationDialogResultType.Submitted),
      );

      chooseFromAddMenu("existingOrganization");
      await settle();

      expect(dialogService.open).toHaveBeenCalledWith(
        AddExistingOrganizationDialogComponent,
        expect.objectContaining({ data: { provider: activeProvider } }),
      );
      expect(providerApiService.getProviderOrganizations).toHaveBeenCalledTimes(2);
    });

    it("opens the manage client name dialog with the client's id, name and seats and reloads after it submits", async () => {
      await render({ clients: [acme] });
      dialogService.open.mockReturnValue(closedWith(ManageClientNameDialogResultType.Submitted));

      await fixture.componentInstance.manageClientName(loadedClient());

      expect(dialogService.open).toHaveBeenCalledWith(
        ManageClientNameDialogComponent,
        expect.objectContaining({
          data: {
            providerId,
            organization: { id: acme.id, name: acme.organizationName, seats: 10 },
          },
        }),
      );
      expect(providerApiService.getProviderOrganizations).toHaveBeenCalledTimes(2);
    });

    it("passes zero seats to the manage client name dialog when the client has none", async () => {
      await render({ clients: [umbrella] });

      await fixture.componentInstance.manageClientName(loadedClient());

      expect(dialogService.open).toHaveBeenCalledWith(
        ManageClientNameDialogComponent,
        expect.objectContaining({
          data: expect.objectContaining({ organization: expect.objectContaining({ seats: 0 }) }),
        }),
      );
    });

    it("opens the manage client subscription dialog with the client and provider and reloads after it submits", async () => {
      const activeProvider = provider();
      await render({ clients: [acme], activeProvider });
      dialogService.open.mockReturnValue(
        closedWith(ManageClientSubscriptionDialogResultType.Submitted),
      );

      await fixture.componentInstance.manageClientSubscription(loadedClient());

      expect(dialogService.open).toHaveBeenCalledWith(
        ManageClientSubscriptionDialogComponent,
        expect.objectContaining({
          data: { organization: loadedClient(), provider: activeProvider },
        }),
      );
      expect(providerApiService.getProviderOrganizations).toHaveBeenCalledTimes(2);
    });
  });

  describe("unlinking a client", () => {
    it("detaches the organization after confirmation, confirms it with a toast and shows the empty state", async () => {
      await render({ clients: [acme] });
      expect(emptyState()).toBeNull();
      const client = loadedClient();
      providerApiService.getProviderOrganizations.mockResolvedValue(clientsResponse([]));

      await fixture.componentInstance.remove(client);
      await settle();

      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({
          title: acme.organizationName,
          content: { key: "detachOrganizationConfirmation" },
          type: "warning",
        }),
      );
      expect(webProviderService.detachOrganization).toHaveBeenCalledWith(providerId, client.id);
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "success",
          message: `detachedOrganization ${acme.organizationName}`,
        }),
      );
      expect(emptyState()).not.toBeNull();
    });

    it("does nothing when the confirmation is cancelled", async () => {
      await render({ clients: [acme] });
      dialogService.openSimpleDialog.mockResolvedValue(false);

      await fixture.componentInstance.remove(loadedClient());

      expect(webProviderService.detachOrganization).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(providerApiService.getProviderOrganizations).toHaveBeenCalledTimes(1);
    });

    it("reports the error instead of a toast when detaching fails", async () => {
      await render({ clients: [acme] });
      const error = new Error("detach failed");
      webProviderService.detachOrganization.mockRejectedValue(error);

      await fixture.componentInstance.remove(loadedClient());

      expect(validationService.showError).toHaveBeenCalledWith(error);
      expect(toastService.showToast).not.toHaveBeenCalled();
    });
  });
});
