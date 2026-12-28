import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormGroup } from "@angular/forms";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import {
  AccessPolicyService,
  ProjectService,
  SecretAccessPoliciesView,
  SecretService,
  SecretView,
} from "@bitwarden/bit-sm";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DIALOG_DATA, DialogRef, DialogService, ToastService } from "@bitwarden/components";

import { AccessPolicySelectorService } from "../../shared/access-policies/access-policy-selector/access-policy-selector.service";

import { OperationType, SecretDialogComponent, SecretOperation } from "./secret-dialog.component";

/** The parts of the dialog its template uses, which the tests drive the same way. */
interface DialogInternals {
  formGroup: FormGroup;
  secretExpirationEnabled: boolean;
  showExpirationReminder: boolean;
}

const internals = (component: SecretDialogComponent) => component as unknown as DialogInternals;

describe("SecretDialogComponent expiration", () => {
  const ORGANIZATION_ID = "org-1";
  const SECRET_ID = "secret-1";
  const SAVED_DATE = "2027-06-01T16:45:12.345Z";
  const EXPIRED_DATE = "2020-06-01T16:45:12.345Z";
  const NEW_DATE = "2028-01-01T00:00:00.000Z";

  let fixture: ComponentFixture<SecretDialogComponent>;
  let component: SecretDialogComponent;
  let secretService: MockProxy<SecretService>;
  let configService: MockProxy<ConfigService>;

  function makeSecret(overrides: Partial<SecretView> = {}): SecretView {
    const secret = new SecretView();
    secret.id = SECRET_ID;
    secret.organizationId = ORGANIZATION_ID;
    secret.name = "name";
    secret.value = "old value";
    secret.note = "note";
    secret.projects = [];
    secret.read = true;
    secret.write = true;
    return Object.assign(secret, overrides);
  }

  async function setup(options: { operation: OperationType; flag: boolean; secret?: SecretView }) {
    const data: SecretOperation = {
      organizationId: ORGANIZATION_ID,
      operation: options.operation,
      secretId: options.operation === OperationType.Edit ? SECRET_ID : undefined,
      organizationEnabled: true,
    };

    secretService = mock<SecretService>();
    secretService.getBySecretId.mockResolvedValue(options.secret ?? makeSecret());

    configService = mock<ConfigService>();
    configService.getFeatureFlag.mockImplementation(
      async (flag: FeatureFlag) => flag === FeatureFlag.SecretExpiration && options.flag,
    );

    const projectService = mock<ProjectService>();
    projectService.getProjects.mockResolvedValue([]);

    const accessPolicyService = mock<AccessPolicyService>();
    const noAccessPolicies = new SecretAccessPoliciesView();
    noAccessPolicies.userAccessPolicies = [];
    noAccessPolicies.groupAccessPolicies = [];
    noAccessPolicies.serviceAccountAccessPolicies = [];
    accessPolicyService.getSecretAccessPolicies.mockResolvedValue(noAccessPolicies);
    accessPolicyService.getPeoplePotentialGrantees.mockResolvedValue([]);
    accessPolicyService.getServiceAccountsPotentialGrantees.mockResolvedValue([]);

    const accessPolicySelectorService = mock<AccessPolicySelectorService>();
    accessPolicySelectorService.showSecretAccessRemovalWarning.mockResolvedValue(false);

    const organizationService = mock<OrganizationService>();
    // An admin does not have to pick a project, which keeps the form simple here.
    organizationService.organizations$.mockReturnValue(
      of([{ id: ORGANIZATION_ID, isAdmin: true }] as any),
    );

    const accountService = mock<AccountService>();
    (accountService as any).activeAccount$ = of({ id: "user-1" });

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      declarations: [SecretDialogComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: data },
        { provide: DialogRef, useValue: mock<DialogRef>() },
        { provide: SecretService, useValue: secretService },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: ProjectService, useValue: projectService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: OrganizationService, useValue: organizationService },
        { provide: AccountService, useValue: accountService },
        { provide: AccessPolicyService, useValue: accessPolicyService },
        { provide: AccessPolicySelectorService, useValue: accessPolicySelectorService },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: ConfigService, useValue: configService },
      ],
    })
      .overrideComponent(SecretDialogComponent, { set: { template: "" } })
      .compileComponents();

    fixture = TestBed.createComponent(SecretDialogComponent);
    component = fixture.componentInstance;
    await component.ngOnInit();
    return internals(component);
  }

  function fillRequiredFields(dialog: DialogInternals) {
    dialog.formGroup.patchValue({ name: "name", value: "value" });
  }

  describe("with the feature flag off", () => {
    it("creates a secret without an expiration date", async () => {
      const dialog = await setup({ operation: OperationType.Add, flag: false });
      fillRequiredFields(dialog);
      // Even if a date somehow got into the form, it must not be sent.
      dialog.formGroup.patchValue({ expiresAt: NEW_DATE });

      await component.submit();

      expect(dialog.secretExpirationEnabled).toBe(false);
      const [, secretView] = secretService.create.mock.calls[0];
      expect("expiresAt" in secretView).toBe(false);
    });

    it("updates a secret without touching its expiration date or showing the reminder", async () => {
      const dialog = await setup({
        operation: OperationType.Edit,
        flag: false,
        secret: makeSecret({ expiresAt: SAVED_DATE }),
      });
      dialog.formGroup.patchValue({ value: "new value", expiresAt: NEW_DATE });

      expect(dialog.showExpirationReminder).toBe(false);
      await component.submit();

      const [, secretView, , valueChanged, expiresAtChanged] = secretService.update.mock.calls[0];
      expect("expiresAt" in secretView).toBe(false);
      expect(valueChanged).toBe(true);
      expect(expiresAtChanged).toBe(false);
    });
  });

  describe("with the feature flag on", () => {
    it("creates a secret with no expiration when none was picked", async () => {
      const dialog = await setup({ operation: OperationType.Add, flag: true });
      fillRequiredFields(dialog);

      await component.submit();

      const [, secretView] = secretService.create.mock.calls[0];
      expect(secretView.expiresAt).toBeNull();
    });

    it("creates a secret with the picked expiration date", async () => {
      const dialog = await setup({ operation: OperationType.Add, flag: true });
      fillRequiredFields(dialog);
      dialog.formGroup.patchValue({ expiresAt: NEW_DATE });

      await component.submit();

      const [, secretView] = secretService.create.mock.calls[0];
      expect(secretView.expiresAt).toBe(NEW_DATE);
    });

    it("loads the saved expiration date into the form", async () => {
      const dialog = await setup({
        operation: OperationType.Edit,
        flag: true,
        secret: makeSecret({ expiresAt: SAVED_DATE }),
      });

      expect(dialog.formGroup.getRawValue().expiresAt).toBe(SAVED_DATE);
    });

    it("does not mark the date as changed when only other fields were edited", async () => {
      const dialog = await setup({
        operation: OperationType.Edit,
        flag: true,
        secret: makeSecret({ expiresAt: SAVED_DATE }),
      });
      dialog.formGroup.patchValue({ notes: "new note" });

      await component.submit();

      const [, , , valueChanged, expiresAtChanged] = secretService.update.mock.calls[0];
      expect(valueChanged).toBe(false);
      expect(expiresAtChanged).toBe(false);
    });

    it("marks the date as changed when a new date was picked", async () => {
      const dialog = await setup({
        operation: OperationType.Edit,
        flag: true,
        secret: makeSecret({ expiresAt: SAVED_DATE }),
      });
      dialog.formGroup.patchValue({ expiresAt: NEW_DATE });

      await component.submit();

      const [, secretView, , , expiresAtChanged] = secretService.update.mock.calls[0];
      expect(secretView.expiresAt).toBe(NEW_DATE);
      expect(expiresAtChanged).toBe(true);
    });

    it("marks the date as changed when it was cleared", async () => {
      const dialog = await setup({
        operation: OperationType.Edit,
        flag: true,
        secret: makeSecret({ expiresAt: SAVED_DATE }),
      });
      dialog.formGroup.patchValue({ expiresAt: null });

      await component.submit();

      const [, secretView, , , expiresAtChanged] = secretService.update.mock.calls[0];
      expect(secretView.expiresAt).toBeNull();
      expect(expiresAtChanged).toBe(true);
    });

    it("marks the date as changed when a date is added to a secret that had none", async () => {
      const dialog = await setup({ operation: OperationType.Edit, flag: true });
      dialog.formGroup.patchValue({ expiresAt: NEW_DATE });

      await component.submit();

      const [, , , , expiresAtChanged] = secretService.update.mock.calls[0];
      expect(expiresAtChanged).toBe(true);
    });

    it("opens an expired secret with a valid form and saves other edits without the date", async () => {
      const dialog = await setup({
        operation: OperationType.Edit,
        flag: true,
        secret: makeSecret({ expiresAt: EXPIRED_DATE }),
      });

      expect(dialog.formGroup.valid).toBe(true);

      dialog.formGroup.patchValue({ notes: "new note" });
      await component.submit();

      expect(secretService.update).toHaveBeenCalledTimes(1);
      const [, , , , expiresAtChanged] = secretService.update.mock.calls[0];
      expect(expiresAtChanged).toBe(false);
    });

    it("locks the date for someone who cannot edit the secret", async () => {
      const dialog = await setup({
        operation: OperationType.Edit,
        flag: true,
        secret: makeSecret({ expiresAt: SAVED_DATE, write: false }),
      });

      expect(dialog.formGroup.controls.expiresAt.disabled).toBe(true);
      expect(dialog.formGroup.getRawValue().expiresAt).toBe(SAVED_DATE);
    });

    describe("reminder after the value changes", () => {
      it("is hidden until the value changes", async () => {
        const dialog = await setup({
          operation: OperationType.Edit,
          flag: true,
          secret: makeSecret({ expiresAt: SAVED_DATE }),
        });

        expect(dialog.showExpirationReminder).toBe(false);
      });

      it("shows when the value changed and the date was left alone, and keeps the date", async () => {
        const dialog = await setup({
          operation: OperationType.Edit,
          flag: true,
          secret: makeSecret({ expiresAt: SAVED_DATE }),
        });
        dialog.formGroup.patchValue({ value: "new value" });

        expect(dialog.showExpirationReminder).toBe(true);
        await component.submit();

        const [, , , valueChanged, expiresAtChanged] = secretService.update.mock.calls[0];
        expect(valueChanged).toBe(true);
        expect(expiresAtChanged).toBe(false);
      });

      it("goes away once the user updates the date", async () => {
        const dialog = await setup({
          operation: OperationType.Edit,
          flag: true,
          secret: makeSecret({ expiresAt: SAVED_DATE }),
        });
        dialog.formGroup.patchValue({ value: "new value", expiresAt: NEW_DATE });

        expect(dialog.showExpirationReminder).toBe(false);
      });

      it("does not show for a secret with no expiration date", async () => {
        const dialog = await setup({ operation: OperationType.Edit, flag: true });
        dialog.formGroup.patchValue({ value: "new value" });

        expect(dialog.showExpirationReminder).toBe(false);
      });

      it("does not show when creating a secret", async () => {
        const dialog = await setup({ operation: OperationType.Add, flag: true });
        dialog.formGroup.patchValue({ value: "new value", expiresAt: NEW_DATE });

        expect(dialog.showExpirationReminder).toBe(false);
      });
    });
  });
});
