import { NO_ERRORS_SCHEMA } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { ActivatedRoute } from "@angular/router";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { ServiceAccountSecretsDetailsView } from "@bitwarden/bit-sm";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DialogService, ToastService } from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";

import { ServiceAccountsListV2Component } from "./service-accounts-list-v2.component";

class TestServiceAccountsListV2Component extends ServiceAccountsListV2Component {
  testSelect(rows: ServiceAccountSecretsDetailsView[]) {
    this.onSelectedChange(rows);
  }
}

function makeServiceAccount(id: string): ServiceAccountSecretsDetailsView {
  const serviceAccount = new ServiceAccountSecretsDetailsView();
  serviceAccount.id = id;
  serviceAccount.name = `machine-account-${id}`;
  return serviceAccount;
}

describe("ServiceAccountsListV2Component", () => {
  let component: TestServiceAccountsListV2Component;
  const toastService = mock<ToastService>();

  beforeEach(async () => {
    jest.clearAllMocks();

    await TestBed.configureTestingModule({
      declarations: [TestServiceAccountsListV2Component],
      providers: [
        { provide: I18nService, useValue: mock<I18nService>() },
        { provide: ToastService, useValue: toastService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: OrganizationService, useValue: mock<OrganizationService>() },
        { provide: ActivatedRoute, useValue: { params: of({}) } },
        { provide: AccountService, useValue: mock<AccountService>() },
        { provide: LogService, useValue: mock<LogService>() },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideTemplate(TestServiceAccountsListV2Component, "")
      .compileComponents();

    component = TestBed.createComponent(TestServiceAccountsListV2Component).componentInstance;
  });

  it("bulk delete emits the selected machine accounts", () => {
    const a = makeServiceAccount("a");
    const b = makeServiceAccount("b");
    const emitted: unknown[][] = [];
    component.deleteServiceAccountsEvent.subscribe((accounts) => emitted.push(accounts));
    component.testSelect([a, b]);

    component.bulkDeleteServiceAccounts();

    expect(emitted).toEqual([[a, b]]);
  });

  it("bulk delete with nothing selected shows an error toast and emits nothing", () => {
    const emitted: unknown[][] = [];
    component.deleteServiceAccountsEvent.subscribe((accounts) => emitted.push(accounts));

    component.bulkDeleteServiceAccounts();

    expect(emitted).toEqual([]);
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "error" }),
    );
  });
});
