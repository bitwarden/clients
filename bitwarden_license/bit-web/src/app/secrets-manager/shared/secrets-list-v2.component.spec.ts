import { NO_ERRORS_SCHEMA } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { ActivatedRoute } from "@angular/router";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { SecretListView } from "@bitwarden/bit-sm";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { DialogService, ToastService } from "@bitwarden/components";

import { SecretsListV2Component } from "./secrets-list-v2.component";

class TestSecretsListV2Component extends SecretsListV2Component {
  testSelect(rows: SecretListView[]) {
    this.onSelectedChange(rows);
  }
}

function makeSecret(id: string): SecretListView {
  const secret = new SecretListView();
  secret.id = id;
  secret.name = `secret-${id}`;
  return secret;
}

describe("SecretsListV2Component", () => {
  let component: TestSecretsListV2Component;
  const toastService = mock<ToastService>();

  beforeEach(async () => {
    jest.clearAllMocks();

    await TestBed.configureTestingModule({
      declarations: [TestSecretsListV2Component],
      providers: [
        { provide: I18nService, useValue: mock<I18nService>() },
        { provide: ToastService, useValue: toastService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: OrganizationService, useValue: mock<OrganizationService>() },
        { provide: ActivatedRoute, useValue: { params: of({}) } },
        { provide: AccountService, useValue: mock<AccountService>() },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: ConfigService, useValue: mock<ConfigService>() },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideTemplate(TestSecretsListV2Component, "")
      .compileComponents();

    component = TestBed.createComponent(TestSecretsListV2Component).componentInstance;
  });

  it("bulk delete emits the selected secrets", () => {
    const a = makeSecret("a");
    const b = makeSecret("b");
    const emitted: SecretListView[][] = [];
    component.deleteSecretsEvent.subscribe((secrets) => emitted.push(secrets));
    component.testSelect([a, b]);

    component.bulkDeleteSecrets();

    expect(emitted).toEqual([[a, b]]);
  });

  it("bulk delete with nothing selected shows an error toast and emits nothing", () => {
    const emitted: SecretListView[][] = [];
    component.deleteSecretsEvent.subscribe((secrets) => emitted.push(secrets));

    component.bulkDeleteSecrets();

    expect(emitted).toEqual([]);
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "error" }),
    );
  });

  it("bulk restore emits the ids of the selected secrets", () => {
    const emitted: string[][] = [];
    component.restoreSecretsEvent.subscribe((ids) => emitted.push(ids));
    component.testSelect([makeSecret("a"), makeSecret("b")]);

    component.bulkRestoreSecrets();

    expect(emitted).toEqual([["a", "b"]]);
  });

  it("bulk restore with nothing selected shows an error toast and emits nothing", () => {
    const emitted: string[][] = [];
    component.restoreSecretsEvent.subscribe((ids) => emitted.push(ids));

    component.bulkRestoreSecrets();

    expect(emitted).toEqual([]);
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "error" }),
    );
  });
});
