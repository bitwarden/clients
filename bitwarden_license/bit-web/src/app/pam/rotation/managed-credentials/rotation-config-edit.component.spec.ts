import { TemplatePortal } from "@angular/cdk/portal";
import { ChangeDetectionStrategy, Component, NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import {
  ActivatedRoute,
  Route,
  Router,
  Routes,
  convertToParamMap,
  provideRouter,
} from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { BehaviorSubject, of } from "rxjs";

import { CollectionAdminService } from "@bitwarden/admin-console/common";
import { CollectionAdminView } from "@bitwarden/common/admin-console/models/collections";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { uuidAsString } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  DialogService,
  LayoutFooterService,
  TabsModule,
  ToastService,
  OptionComponent,
} from "@bitwarden/components";
import type { CipherId } from "@bitwarden/sdk-internal";

import { enMessage } from "../../testing/en-messages";
import { leaveThroughGuard } from "../../testing/unsaved-changes";
import { CONFIG_QUERY_PARAM, THEN_CREDENTIAL, THEN_QUERY_PARAM } from "../create-flow";
import {
  ManagedCredentialDraft,
  ManagedCredentialDraftService,
} from "../managed-credential-draft.service";
import { OrgCiphersService } from "../org-ciphers.service";
import type {
  AccessConnector,
  RotationJob,
  RotationConfigView,
  RotationConfigDetailView,
  RotationConfigId,
  TargetSystemId,
  TargetSystemView,
} from "../rotation";
import { QuartzSchedulePreset, TargetSystemKind, TargetSystemStatus } from "../rotation";
import { ROTATION_TABS, rotationLink } from "../rotation-links";
import type { RotationConfigDescription } from "../rotation-sdk.service";
import { RotationSdkService } from "../rotation-sdk.service";
import { rotationRoutes } from "../rotation.routes";
import { TargetSystemsService } from "../target-systems/target-systems.service";
import {
  CIPHER_ID,
  accessConnector,
  ORGANIZATION_ID,
  TARGET_SYSTEM_ID,
  configId,
  sysId,
  rotationConfig,
  rotationAttempt,
  rotationConfigActions,
  rotationConfigDescription,
  rotationConfigDetail,
  rotationJob,
  rotationConfigSealedFields,
  targetSystem,
  targetSystemSealedFields,
  unverifiableRotationConfig,
} from "../testing/rotation-builders";

import { RotationConfigEditComponent } from "./rotation-config-edit.component";

const i18nFake: Pick<I18nService, "t" | "translate"> = {
  t: (id: string) => id,
  translate: (id: string) => id,
};

const ORG_ID = ORGANIZATION_ID;

// JSDOM implements no ResizeObserver.
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

/** The daily preset the loaded config sits on; the rest of the table resolves to nothing. */
const DAILY_CRON = "0 0 0 * * ?";

/** Stub for the rotation shell route. */
const ROUTE_PARENT = { snapshot: { params: {} } };

/** The config the edit page loads: daily schedule, idle, automatic. */
function loadedConfig(overrides: Partial<RotationConfigView> = {}): RotationConfigDetailView {
  return rotationConfigDetail({
    config: rotationConfig({
      id: configId("cfg-1"),
      sealed: rotationConfigSealedFields({ accountIdentity: "admin@example.com" }),
      scheduleCron: DAILY_CRON,
      ...overrides,
    }),
  });
}

function vaultItem(overrides: Partial<CipherView> = {}): CipherView {
  return Object.assign(new CipherView(), {
    id: CIPHER_ID,
    name: "Splunk forwarder account",
    collectionIds: [],
    ...overrides,
  });
}

type SetupOptions = {
  configId?: RotationConfigId;
  existingConfig?: RotationConfigDetailView | null;
  /** Route query params, for the create page's `?targetSystemId=` handoff. */
  queryParams?: Record<string, string>;
  /** The target systems the picker sees; defaults to one active target. */
  targetSystems?: TargetSystemView[];
  /** The `:tab` segment the edit page is opened on. */
  tab?: string;
  /** Render the page's own markup instead of the stub, for the specs that read the DOM. */
  template?: "real";
  /** Fails the org-wide read the create form's pickers are built from. */
  listConfigsRejects?: boolean;
  /** Fails the target-system read, which reports on `loadError$` instead of rejecting. */
  targetSystemsLoadFails?: boolean;
  /** Fails the read of the config the edit page's URL names. */
  getConfigRejects?: boolean;
  /** The org's access connectors; the read fails when `null`. */
  connectors?: AccessConnector[] | null;
  /** A form left behind by the add flow, to be restored. */
  draft?: ManagedCredentialDraft;
  /** What the SDK says the loaded config can do; defaults to an idle automatic config. */
  description?: RotationConfigDescription;
  /** The org's collections, for naming the credential's shared folders. */
  collections?: CollectionAdminView[];
  /** The vault items the page can name; defaults to one named for the loaded config's cipher. */
  ciphers?: CipherView[];
};

function setup(options: SetupOptions = {}) {
  const {
    configId,
    existingConfig,
    queryParams,
    targetSystems,
    tab = "configuration",
    template,
    listConfigsRejects = false,
    targetSystemsLoadFails = false,
    getConfigRejects = false,
    connectors = [],
    draft,
    description,
    collections = [],
    ciphers = [vaultItem()],
  } = options;

  const target = targetSystem();

  const rotationSdk: jest.Mocked<
    Pick<
      RotationSdkService,
      | "listConfigs"
      | "listConnectors"
      | "describeConfigs"
      | "getConfig"
      | "createConfig"
      | "updateConfig"
      | "deleteConfig"
      | "pauseConfig"
      | "resumeConfig"
      | "rotateNow"
      | "recordManualRotation"
      | "assignTarget"
      | "presetForCron"
      | "cronForPreset"
      | "isLikelyQuartzCron"
    >
  > = {
    listConfigs: listConfigsRejects
      ? jest.fn().mockRejectedValue(new Error("boom"))
      : jest.fn().mockResolvedValue([]),
    listConnectors:
      connectors == null
        ? jest.fn().mockRejectedValue(new Error("boom"))
        : jest.fn().mockResolvedValue(connectors),
    describeConfigs: jest.fn(
      async (
        configs: readonly RotationConfigView[],
        _statuses: ReadonlyMap<TargetSystemId, TargetSystemStatus>,
      ) => new Map(configs.map((c) => [c.id, description ?? rotationConfigDescription()])),
    ),
    getConfig: getConfigRejects
      ? jest.fn().mockRejectedValue(new Error("boom"))
      : jest.fn().mockResolvedValue(existingConfig ?? loadedConfig()),
    createConfig: jest.fn().mockResolvedValue(loadedConfig()),
    updateConfig: jest.fn().mockResolvedValue(loadedConfig()),
    deleteConfig: jest.fn().mockResolvedValue(undefined),
    pauseConfig: jest.fn().mockResolvedValue(undefined),
    resumeConfig: jest.fn().mockResolvedValue(undefined),
    rotateNow: jest.fn().mockResolvedValue(undefined),
    recordManualRotation: jest.fn().mockResolvedValue(undefined),
    assignTarget: jest.fn().mockResolvedValue(undefined),
    presetForCron: jest.fn(async (cron: string | null) =>
      cron === DAILY_CRON ? QuartzSchedulePreset.Daily : QuartzSchedulePreset.None,
    ),
    cronForPreset: jest.fn(async (preset: QuartzSchedulePreset) =>
      preset === QuartzSchedulePreset.Daily ? DAILY_CRON : null,
    ),
    isLikelyQuartzCron: jest.fn().mockResolvedValue(true),
  };

  const dialogService = { openSimpleDialog: jest.fn().mockResolvedValue(true) };

  const targetSystemsLoadError = new BehaviorSubject<unknown | null>(null);
  const targetSystemsService = {
    systems$: new BehaviorSubject(targetSystems ?? [target]),
    loadError$: targetSystemsLoadError,
    load: jest.fn(async () => {
      targetSystemsLoadError.next(targetSystemsLoadFails ? new Error("boom") : null);
    }),
  };

  const orgCiphersService = {
    ciphers$: new BehaviorSubject(ciphers),
    editableCiphers$: new BehaviorSubject(ciphers),
    cipherNameById$: new BehaviorSubject(new Map<CipherId, string>()),
    loading$: new BehaviorSubject(false),
    load: jest.fn().mockResolvedValue(undefined),
  };

  const toastService = { showToast: jest.fn() };

  const collectionAdminService = {
    collectionAdminViews$: jest.fn().mockReturnValue(of(collections)),
  };

  if (template === "real") {
    TestBed.overrideComponent(RotationConfigEditComponent, {
      remove: { imports: [TabsModule] },
      add: { schemas: [NO_ERRORS_SCHEMA] },
    });
  } else {
    TestBed.overrideComponent(RotationConfigEditComponent, {
      set: { template: "<div>stub</div>", imports: [] },
    });
  }

  // The component's own providers shadow module-level mocks, so override them directly.
  TestBed.overrideProvider(OrgCiphersService, { useValue: orgCiphersService });
  TestBed.overrideProvider(TargetSystemsService, { useValue: targetSystemsService });

  const routeParams = {
    organizationId: ORGANIZATION_ID,
    ...(configId ? { configId, tab } : {}),
  };

  TestBed.configureTestingModule({
    imports: [RotationConfigEditComponent, ReactiveFormsModule, NoopAnimationsModule],
    providers: [
      provideRouter([{ path: "**", children: [] }]),
      {
        provide: ActivatedRoute,
        useValue: {
          snapshot: {
            params: routeParams,
            queryParams: queryParams ?? {},
          },
          paramMap: of(convertToParamMap(routeParams)),
          parent: ROUTE_PARENT,
        },
      },
      { provide: RotationSdkService, useValue: rotationSdk },
      { provide: TargetSystemsService, useValue: targetSystemsService },
      { provide: OrgCiphersService, useValue: orgCiphersService },
      { provide: ToastService, useValue: toastService },
      { provide: DialogService, useValue: dialogService },
      { provide: I18nService, useValue: i18nFake },
      { provide: ConfigService, useValue: { getFeatureFlag$: () => of(true) } },
      { provide: CollectionAdminService, useValue: collectionAdminService },
      { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
    ],
  });

  if (draft != null) {
    TestBed.inject(ManagedCredentialDraftService).save(draft);
  }

  const fixture = TestBed.createComponent(RotationConfigEditComponent);
  const component = fixture.componentInstance as any;
  fixture.detectChanges();

  return {
    fixture,
    component,
    rotationSdk,
    targetSystemsService,
    orgCiphersService,
    toastService,
    dialogService,
  };
}

/** An edit page rendered from its own template, settled, for the specs that read the DOM. */
async function renderPage(
  options: SetupOptions = {},
): Promise<ComponentFixture<RotationConfigEditComponent>> {
  const { fixture } = setup({ configId: configId("cfg-1"), template: "real", ...options });
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

function actionButton(
  fixture: ComponentFixture<RotationConfigEditComponent>,
  name: "save" | "delete",
): HTMLButtonElement | null {
  return fixture.nativeElement.querySelector(`#rotation-config-edit_button_${name}`);
}

describe("RotationConfigEditComponent: CREATE mode", () => {
  it("starts in create mode when no configId is present", () => {
    const { component } = setup();
    expect(component.editing).toBe(false);
  });

  it("loads target systems and ciphers on init", async () => {
    const { fixture, targetSystemsService, orgCiphersService } = setup();
    await fixture.whenStable();
    expect(targetSystemsService.load).toHaveBeenCalledWith(ORG_ID);
    expect(orgCiphersService.load).toHaveBeenCalledWith(ORG_ID);
  });

  it("calls rotationSdk.createConfig on valid create submit", async () => {
    const { component, rotationSdk, fixture } = setup();
    await fixture.whenStable();

    component.createForm.setValue({
      cipherId: CIPHER_ID,
      targetSystemId: TARGET_SYSTEM_ID,
      accountIdentity: "admin@example.com",
      terminateSessions: false,
      scheduleCron: null,
      rotateOnAccessEnd: false,
    });

    await component.submitCreate();
    expect(rotationSdk.createConfig).toHaveBeenCalled();
  });

  it("does not call createConfig when form is invalid", async () => {
    const { component, rotationSdk } = setup();
    await component.submitCreate();
    expect(rotationSdk.createConfig).not.toHaveBeenCalled();
  });

  it("sends the credential, the target and the settings the operator picked", async () => {
    const { component, rotationSdk, fixture } = setup();
    await fixture.whenStable();

    component.createForm.setValue({
      cipherId: CIPHER_ID,
      targetSystemId: TARGET_SYSTEM_ID,
      accountIdentity: "admin@example.com",
      terminateSessions: true,
      scheduleCron: DAILY_CRON,
      rotateOnAccessEnd: true,
    });

    await component.submitCreate();

    expect(rotationSdk.createConfig).toHaveBeenCalledWith(ORG_ID, {
      cipherId: CIPHER_ID,
      targetSystemId: TARGET_SYSTEM_ID,
      accountIdentity: "admin@example.com",
      terminateSessions: true,
      scheduleCron: DAILY_CRON,
      rotateOnAccessEnd: true,
    });
  });

  it("reports a refused create and stays on the form", async () => {
    const { component, rotationSdk, fixture, toastService } = setup();
    await fixture.whenStable();
    rotationSdk.createConfig.mockRejectedValue(new Error("boom"));
    const nav = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);

    component.createForm.setValue({
      cipherId: CIPHER_ID,
      targetSystemId: TARGET_SYSTEM_ID,
      accountIdentity: "admin@example.com",
      terminateSessions: false,
      scheduleCron: null,
      rotateOnAccessEnd: false,
    });
    await component.submitCreate();

    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "error" }),
    );
    expect(nav).not.toHaveBeenCalled();
  });

  it("clears session termination when the picked target cannot terminate", async () => {
    const manual = targetSystem({
      id: sysId("sys-manual"),
      method: "manual",
      sealed: undefined,
    });
    const { component, rotationSdk, fixture } = setup({ targetSystems: [targetSystem(), manual] });
    await fixture.whenStable();

    component.createForm.controls.cipherId.setValue(CIPHER_ID);
    component.createForm.controls.accountIdentity.setValue("admin@example.com");
    component.createForm.controls.targetSystemId.setValue(TARGET_SYSTEM_ID);
    component.createForm.controls.terminateSessions.setValue(true);

    component.createForm.controls.targetSystemId.setValue(String(manual.id));

    expect(component.createForm.controls.terminateSessions.value).toBe(false);
    expect(component.createForm.controls.terminateSessions.disabled).toBe(true);

    await component.submitCreate();

    expect(rotationSdk.createConfig).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ terminateSessions: false }),
    );
  });

  it("offers session termination again for a target that supports it", async () => {
    const manual = targetSystem({
      id: sysId("sys-manual"),
      method: "manual",
      sealed: undefined,
    });
    const { component, fixture } = setup({ targetSystems: [targetSystem(), manual] });
    await fixture.whenStable();

    component.createForm.controls.targetSystemId.setValue(String(manual.id));
    component.createForm.controls.targetSystemId.setValue(TARGET_SYSTEM_ID);

    expect(component.createForm.controls.terminateSessions.disabled).toBe(false);
  });

  it("disables termination with an 'unknown' hint for an active target with no verified sealed fields", async () => {
    // `pending_seal` targets never reach the create picker, so this is the only unverified shape.
    const unverifiable = targetSystem({
      id: sysId("sys-unverifiable"),
      method: "automatic",
      sealed: undefined,
    });
    const { component, fixture } = setup({ targetSystems: [unverifiable] });
    await fixture.whenStable();

    component.createForm.controls.targetSystemId.setValue(String(unverifiable.id));

    expect(component.createForm.controls.terminateSessions.disabled).toBe(true);
    expect(component.terminateSessionsUnknown()).toBe(true);
  });
});

describe("RotationConfigEditComponent: add form", () => {
  const manual = targetSystem({ id: sysId("sys-manual"), name: "Ledger", method: "manual" });
  const noSessions = targetSystem({
    id: sysId("sys-nosessions"),
    name: "Scripted",
    sealed: targetSystemSealedFields({ supportsSessionTermination: false }),
  });

  const connectedTo = (system: TargetSystemView) =>
    accessConnector({ assignedTargetSystemIds: [system.id] });

  async function ready(options: SetupOptions = {}) {
    const api = setup(options);
    await api.fixture.whenStable();
    api.fixture.detectChanges();
    return api;
  }

  describe("the target picker", () => {
    it("describes manual targets and automatic ones with no connected connector", async () => {
      const { component } = await ready({ targetSystems: [targetSystem(), manual, noSessions] });

      expect(component.targetOptions()).toEqual([
        expect.objectContaining({
          name: "Prod Entra",
          description: "pamRotationConfigTargetNoConnector",
        }),
        expect.objectContaining({ name: "Ledger", description: "pamRotationConfigTargetManual" }),
        expect.objectContaining({
          name: "Scripted",
          description: "pamRotationConfigTargetNoConnector",
        }),
      ]);
    });

    it("leaves a target with an enabled, connected connector undescribed", async () => {
      const system = targetSystem();
      const { component } = await ready({
        targetSystems: [system],
        connectors: [connectedTo(system)],
      });

      expect(component.targetOptions()[0].description).toBeUndefined();
    });

    it("does not count a disabled or disconnected connector as connected", async () => {
      const system = targetSystem();
      const { component } = await ready({
        targetSystems: [system],
        connectors: [
          { ...connectedTo(system), status: "disabled" } as AccessConnector,
          { ...connectedTo(system), isConnected: false } as AccessConnector,
        ],
      });

      expect(component.targetOptions()[0].description).toBe("pamRotationConfigTargetNoConnector");
    });

    it("describes nothing about connectors when the connector read fails", async () => {
      const { component } = await ready({
        targetSystems: [targetSystem(), manual],
        connectors: null,
      });
      component.createForm.controls.targetSystemId.setValue(TARGET_SYSTEM_ID);

      expect(component.targetOptions()[0].description).toBeUndefined();
      expect(component.targetOptions()[1].description).toBe("pamRotationConfigTargetManual");
      expect(component.selectedTargetNotConnected()).toBe(false);
    });
  });

  describe("choosing a target", () => {
    it("flags a manual target and disables both triggers with the reason", async () => {
      const { component } = await ready({ targetSystems: [targetSystem(), manual] });
      component.createForm.controls.rotateOnAccessEnd.setValue(true);

      component.createForm.controls.targetSystemId.setValue(String(manual.id));

      expect(component.selectedTargetIsManual()).toBe(true);
      expect(component.selectedTargetNotConnected()).toBe(false);
      expect(component.createForm.controls.rotateOnAccessEnd.value).toBe(false);
      expect(component.createForm.controls.rotateOnAccessEnd.disabled).toBe(true);
      expect(component.createForm.controls.terminateSessions.disabled).toBe(true);
      expect(component.terminateSessionsReasonKey()).toBe("pamRotationConfigAutomaticOnly");
    });

    it("re-enables access-end rotation when an automatic target is picked again", async () => {
      const { component } = await ready({ targetSystems: [targetSystem(), manual] });
      component.createForm.controls.targetSystemId.setValue(String(manual.id));

      component.createForm.controls.targetSystemId.setValue(TARGET_SYSTEM_ID);

      expect(component.createForm.controls.rotateOnAccessEnd.enabled).toBe(true);
    });

    it("warns about an automatic target with no connected connector", async () => {
      const { component } = await ready();

      component.createForm.controls.targetSystemId.setValue(TARGET_SYSTEM_ID);

      expect(component.selectedTargetNotConnected()).toBe(true);
      expect(component.selectedTargetIsManual()).toBe(false);
    });

    it("shows no warning for a target with a connected connector", async () => {
      const system = targetSystem();
      const { component } = await ready({
        targetSystems: [system],
        connectors: [connectedTo(system)],
      });

      component.createForm.controls.targetSystemId.setValue(TARGET_SYSTEM_ID);

      expect(component.selectedTargetNotConnected()).toBe(false);
      expect(component.terminateSessionsReasonKey()).toBeNull();
    });

    it("says when End active sessions becomes available, before a target and for one that cannot", async () => {
      const { component } = await ready({ targetSystems: [targetSystem(), noSessions] });

      expect(component.terminateSessionsReasonKey()).toBe(
        "pamRotationConfigEndSessionsAvailableOnce",
      );

      component.createForm.controls.targetSystemId.setValue(String(noSessions.id));
      expect(component.terminateSessionsReasonKey()).toBe(
        "pamRotationConfigEndSessionsAvailableOnce",
      );
    });
  });

  describe("saving", () => {
    it("toasts 'Managed credential added' and returns to the list", async () => {
      const { component, toastService } = await ready();
      const nav = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
      component.createForm.patchValue({
        cipherId: CIPHER_ID,
        targetSystemId: TARGET_SYSTEM_ID,
        accountIdentity: "admin@example.com",
      });

      await component.submitCreate();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "pamRotationConfigAddedSuccess",
      });
      expect(nav).toHaveBeenCalledWith(rotationLink(ORG_ID, ROTATION_TABS.managedCredentials));
    });
  });

  describe("the round trip through target-system creation", () => {
    const draft: ManagedCredentialDraft = {
      organizationId: ORG_ID,
      cipherId: String(CIPHER_ID),
      targetSystemId: "",
      accountIdentity: "ado-svc@acme.onmicrosoft.com",
      scheduleCron: DAILY_CRON,
      rotateOnAccessEnd: true,
      terminateSessions: false,
    };

    it("stores what was entered before leaving for the target page", async () => {
      const { component } = await ready();
      jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
      component.createForm.patchValue({
        cipherId: CIPHER_ID,
        accountIdentity: "ado-svc@acme.onmicrosoft.com",
        scheduleCron: DAILY_CRON,
        rotateOnAccessEnd: true,
      });

      await component.createTargetSystem();

      expect(TestBed.inject(ManagedCredentialDraftService).take(ORG_ID)).toEqual(
        expect.objectContaining({
          cipherId: CIPHER_ID,
          accountIdentity: "ado-svc@acme.onmicrosoft.com",
          scheduleCron: DAILY_CRON,
          rotateOnAccessEnd: true,
        }),
      );
    });

    it("restores the draft and then applies the new target", async () => {
      const { component } = await ready({
        draft,
        queryParams: { targetSystemId: uuidAsString(TARGET_SYSTEM_ID) },
      });

      expect(component.createForm.getRawValue()).toEqual({
        cipherId: CIPHER_ID,
        targetSystemId: TARGET_SYSTEM_ID,
        accountIdentity: "ado-svc@acme.onmicrosoft.com",
        terminateSessions: false,
        scheduleCron: DAILY_CRON,
        rotateOnAccessEnd: true,
      });
    });

    it("restores the draft with no target change on Cancel", async () => {
      const { component } = await ready({ draft });

      expect(component.createForm.controls.accountIdentity.value).toBe(
        "ado-svc@acme.onmicrosoft.com",
      );
      expect(component.createForm.controls.targetSystemId.value).toBe("");
    });

    it("keeps a restored draft unsaved, so leaving still asks", async () => {
      const { component, dialogService } = await ready({ draft });
      dialogService.openSimpleDialog.mockResolvedValue(false);

      await expect(leaveThroughGuard(component)).resolves.toBe(false);
    });

    it("reads the draft once", async () => {
      await ready({ draft });

      expect(TestBed.inject(ManagedCredentialDraftService).take(ORG_ID)).toBeNull();
    });

    it("ignores a draft left by another organization", async () => {
      const { component } = await ready({
        draft: {
          ...draft,
          organizationId: "other-org" as ManagedCredentialDraft["organizationId"],
        },
      });

      expect(component.createForm.controls.accountIdentity.value).toBe("");
    });
  });

  describe("the rendered form", () => {
    it("orders the sections and fields as designed", async () => {
      const { fixture } = await ready({ template: "real" });
      const el = fixture.nativeElement as HTMLElement;

      expect([...el.querySelectorAll("h2")].map((h) => h.textContent?.trim())).toEqual([
        "pamRotationConfigCreateHeading",
        "pamRotationConfigTriggersHeading",
        "pamRotationConfigAfterRotationHeading",
      ]);
      const text = [...el.querySelectorAll("form > bit-section bit-label")]
        .map((l) => l.textContent ?? "")
        .join("|");
      const order = [
        "pamRotationConfigCredentialName",
        "pamRotationConfigTargetSystem",
        "pamRotationConfigAccountId",
        "pamRotationConfigScheduleLabel",
        "pamRotationConfigRotateOnAccessEnd",
        "pamRotationConfigEndSessions",
      ].map((key) => text.indexOf(key));
      expect(order.every((i) => i >= 0)).toBe(true);
      expect(order).toEqual([...order].sort((x, y) => x - y));
      expect(el.querySelector("select#rotation-config-edit_select_cipher")).toBeNull();
      expect(el.querySelector("select#rotation-config-edit_select_target-system")).toBeNull();
    });

    it("offers Add target system as the last option in the target menu, not as a link", async () => {
      const { fixture } = await ready({ template: "real" });
      const el = fixture.nativeElement as HTMLElement;

      expect(el.querySelector("#rotation-config-edit_button_new-target-system")).toBeNull();
      const select = fixture.debugElement.query(
        By.css("#rotation-config-edit_select_target-system"),
      ).componentInstance;
      const options = select["options"]() as OptionComponent<string>[];
      expect(options.at(-1)?.label()).toBe("pamTargetSystemCreateTitle");
      expect(options.at(-1)?.icon()).toBe("bwi-plus");
    });

    it("saves the previous target in the draft and leaves for target creation on choosing it", async () => {
      const { component } = await ready();
      const nav = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
      component.createForm.patchValue({ targetSystemId: uuidAsString(TARGET_SYSTEM_ID) });

      component.createForm.controls.targetSystemId.setValue("__add-target-system__");

      expect(component.createForm.controls.targetSystemId.value).toBe(
        uuidAsString(TARGET_SYSTEM_ID),
      );
      expect(TestBed.inject(ManagedCredentialDraftService).take(ORG_ID)).toEqual(
        expect.objectContaining({ targetSystemId: uuidAsString(TARGET_SYSTEM_ID) }),
      );
      expect(nav).toHaveBeenCalledWith(
        ["target-systems", "new"],
        expect.objectContaining({ queryParams: { then: "managed-credential" } }),
      );
    });

    it("restores an empty target when Add target system is chosen with nothing selected", async () => {
      const { component } = await ready();
      jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);

      component.createForm.controls.targetSystemId.setValue("__add-target-system__");

      expect(component.createForm.controls.targetSystemId.value).toBe("");
      expect(TestBed.inject(ManagedCredentialDraftService).take(ORG_ID)).toEqual(
        expect.objectContaining({ targetSystemId: "" }),
      );
    });

    it("shows the manual callout without a link, and the not-connected warning for an automatic target", async () => {
      const { fixture, component } = await ready({
        template: "real",
        targetSystems: [targetSystem(), manual],
      });
      const el = fixture.nativeElement as HTMLElement;

      component.createForm.controls.targetSystemId.setValue(String(manual.id));
      fixture.detectChanges();
      const manualCallout = el.querySelector("#rotation-config-edit_callout_target-manual")!;
      expect(manualCallout.textContent).toContain("pamRotationConfigCalloutTargetManual");
      expect(manualCallout.querySelector("a")).toBeNull();
      expect(el.querySelector("#rotation-config-edit_callout_target-not-connected")).toBeNull();

      component.createForm.controls.targetSystemId.setValue(TARGET_SYSTEM_ID);
      fixture.detectChanges();
      const warning = el.querySelector("#rotation-config-edit_callout_target-not-connected")!;
      expect(warning.textContent).toContain("pamRotationConfigCalloutTargetNotConnected");
      expect(warning.querySelector("a")).toBeNull();
      expect(el.querySelector("#rotation-config-edit_callout_target-manual")).toBeNull();
    });

    it("marks the account ID as required", async () => {
      const { fixture } = await ready({ template: "real" });
      const el = fixture.nativeElement as HTMLElement;

      expect(
        el.querySelector("#rotation-config-edit_input_account-identity")!.hasAttribute("required"),
      ).toBe(true);
    });

    describe("the account ID hint", () => {
      const accountIdHint = (el: HTMLElement) =>
        el
          .querySelector("#rotation-config-edit_input_account-identity")
          ?.closest("bit-form-field")
          ?.querySelector("bit-hint")
          ?.textContent?.trim();

      it("is the generic hint before a target is picked", async () => {
        const { fixture } = await ready({ template: "real" });

        expect(accountIdHint(fixture.nativeElement)).toBe("pamRotationConfigUsernameHint");
      });

      it.each([
        ["entra", "pamRotationDetailUsernameHintEntra"],
        ["custom_script", "pamRotationDetailUsernameHintCustomScript"],
        ["database", "pamRotationDetailUsernameHintDatabase"],
        ["host_local_admin", "pamRotationDetailUsernameHintHost"],
        ["active_directory", "pamRotationDetailUsernameHintDefault"],
      ] as const)("follows the picked %s target", async (kind, key) => {
        const system = targetSystem({ sealed: targetSystemSealedFields({ kind }) });
        const { fixture, component } = await ready({ template: "real", targetSystems: [system] });

        component.createForm.controls.targetSystemId.setValue(String(system.id));
        fixture.detectChanges();

        expect(accountIdHint(fixture.nativeElement)).toBe(key);
      });

      it("is the manual hint for a manual target", async () => {
        const { fixture, component } = await ready({
          template: "real",
          targetSystems: [targetSystem(), manual],
        });

        component.createForm.controls.targetSystemId.setValue(String(manual.id));
        fixture.detectChanges();

        expect(accountIdHint(fixture.nativeElement)).toBe("pamRotationDetailUsernameHintManual");
      });
    });

    it("labels the schedule Due schedule for a manual target", async () => {
      const { fixture, component } = await ready({
        template: "real",
        targetSystems: [targetSystem(), manual],
      });
      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain("pamRotationConfigScheduleLabel");

      component.createForm.controls.targetSystemId.setValue(String(manual.id));
      fixture.detectChanges();

      expect(el.textContent).toContain("pamRotationDetailDueSchedule");
      expect(el.textContent).not.toContain("pamRotationConfigScheduleLabel");
    });
  });

  describe("the pinned Save bar", () => {
    const footerPortal = () =>
      TestBed.inject(LayoutFooterService).portal() as TemplatePortal | undefined;

    /** Stamps the pinned template, which only the app layout would otherwise render. */
    function renderFooter(): HTMLElement {
      const portal = footerPortal()!;
      const view = portal.templateRef.createEmbeddedView(portal.context);
      view.detectChanges();
      return view.rootNodes.find((node): node is HTMLElement => node instanceof HTMLElement)!;
    }

    it("is absent before the admin enters anything", async () => {
      const { fixture } = await ready({ template: "real" });

      expect(footerPortal()).toBeUndefined();
      expect(fixture.nativeElement.querySelector("#rotation-config-edit_button_save")).toBeNull();
    });

    it("pins Save and Cancel once there is input, and saves from there", async () => {
      const { fixture, component, rotationSdk } = await ready({ template: "real" });
      jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);

      component.createForm.patchValue({
        cipherId: CIPHER_ID,
        targetSystemId: TARGET_SYSTEM_ID,
        accountIdentity: "admin@example.com",
      });
      fixture.detectChanges();
      const footer = renderFooter();
      expect(footer.querySelector("#rotation-config-edit_button_cancel")).toBeTruthy();

      footer.querySelector<HTMLButtonElement>("#rotation-config-edit_button_save")!.click();
      await fixture.whenStable();

      expect(rotationSdk.createConfig).toHaveBeenCalled();
    });

    it("shows straight away for a restored draft", async () => {
      const { fixture } = await ready({
        template: "real",
        draft: {
          organizationId: ORG_ID,
          cipherId: String(CIPHER_ID),
          targetSystemId: "",
          accountIdentity: "ado-svc@acme.onmicrosoft.com",
          scheduleCron: null,
          rotateOnAccessEnd: false,
          terminateSessions: false,
        },
      });
      fixture.detectChanges();

      expect(footerPortal()).toBeDefined();
    });

    it("leaves the layout footer when the page goes away", async () => {
      const { fixture, component } = await ready({ template: "real" });
      component.createForm.patchValue({ accountIdentity: "admin@example.com" });
      fixture.detectChanges();
      expect(footerPortal()).toBeDefined();

      fixture.destroy();

      expect(footerPortal()).toBeUndefined();
    });
  });
});

describe("RotationConfigEditComponent: target-system handoff", () => {
  it("preselects the target named by ?targetSystemId", async () => {
    const { component, fixture } = setup({
      queryParams: { targetSystemId: uuidAsString(TARGET_SYSTEM_ID) },
    });
    await fixture.whenStable();

    expect(component.createForm.controls.targetSystemId.value).toBe(TARGET_SYSTEM_ID);
  });

  it("leaves the picker unset when ?targetSystemId names no loaded target", async () => {
    const { component, fixture } = setup({
      queryParams: { targetSystemId: uuidAsString(sysId("sys-gone")) },
    });
    await fixture.whenStable();

    expect(component.createForm.controls.targetSystemId.value).toBe("");
  });

  it("leaves the picker unset when the named target is disabled", async () => {
    const { component, fixture } = setup({
      queryParams: { targetSystemId: uuidAsString(TARGET_SYSTEM_ID) },
      targetSystems: [targetSystem({ status: "disabled" } as Partial<TargetSystemView>)],
    });
    await fixture.whenStable();

    expect(component.createForm.controls.targetSystemId.value).toBe("");
  });

  it("reports no active target systems when the org has none", async () => {
    const { component, fixture } = setup({ targetSystems: [] });
    await fixture.whenStable();

    expect(component.hasActiveTargetSystems()).toBe(false);
  });

  it("reports no active target systems when every target is disabled", async () => {
    const { component, fixture } = setup({
      targetSystems: [targetSystem({ status: "disabled" } as Partial<TargetSystemView>)],
    });
    await fixture.whenStable();

    expect(component.hasActiveTargetSystems()).toBe(false);
  });

  it("does not treat a preselected target as unsaved input", async () => {
    const { component, fixture, dialogService } = setup({
      queryParams: { targetSystemId: uuidAsString(TARGET_SYSTEM_ID) },
    });
    await fixture.whenStable();

    await expect(leaveThroughGuard(component)).resolves.toBe(true);
    expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
  });

  describe("load error state", () => {
    async function renderFailedCreate() {
      const api = setup({ template: "real", listConfigsRejects: true });
      await api.fixture.whenStable();
      api.fixture.detectChanges();
      return api;
    }

    it("reports the failure instead of a form whose pickers cannot be filled", async () => {
      const { fixture } = await renderFailedCreate();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector("pam-rotation-load-error")).not.toBeNull();
      expect(el.textContent).toContain("pamRotationListLoadErrorTitle");
      expect(el.textContent).not.toContain("pamRotationConfigNoActiveTargetSystems");
      expect(el.querySelector('[data-testid="rotation-config-edit-loading"]')).toBeNull();
    });

    it("reports a failed target-system read rather than an empty picker", async () => {
      const api = setup({ template: "real", targetSystemsLoadFails: true, targetSystems: [] });
      await api.fixture.whenStable();
      api.fixture.detectChanges();

      const el = api.fixture.nativeElement as HTMLElement;
      expect(el.querySelector("pam-rotation-load-error")).not.toBeNull();
      expect(el.textContent).not.toContain("pamRotationConfigNoActiveTargetSystems");
    });

    it("does not announce a failed load as loaded", async () => {
      const { fixture } = await renderFailedCreate();

      expect(
        (fixture.nativeElement as HTMLElement)
          .querySelector('[data-testid="rotation-loading-status"]')!
          .textContent?.trim(),
      ).toBe("");
    });

    it("re-reads from the error state, and shows the form once the reads land", async () => {
      const { fixture, component, rotationSdk } = await renderFailedCreate();
      rotationSdk.listConfigs.mockResolvedValue([]);

      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>("#rotation-load-error_button_retry")!
        .click();
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component.loadError()).toBeNull();
      expect(fixture.nativeElement.querySelector("pam-rotation-load-error")).toBeNull();
      expect(
        fixture.nativeElement.querySelector("#rotation-config-edit_select_cipher"),
      ).not.toBeNull();
    });
  });

  it("navigates to the target-system create page marked to return here", async () => {
    const { component, fixture } = setup();
    await fixture.whenStable();
    const router = TestBed.inject(Router);
    const nav = jest.spyOn(router, "navigate").mockResolvedValue(true);

    await component.createTargetSystem();

    expect(nav).toHaveBeenCalledWith(
      ["target-systems", "new"],
      expect.objectContaining({
        relativeTo: ROUTE_PARENT,
        queryParams: { then: "managed-credential" },
      }),
    );
  });
});

describe("RotationConfigEditComponent: EDIT mode", () => {
  it("starts in edit mode when configId param is present", () => {
    const { component } = setup({ configId: configId("cfg-1") });
    expect(component.editing).toBe(true);
  });

  it("fetches the rotation config details on init", async () => {
    const { fixture, rotationSdk } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    expect(rotationSdk.getConfig).toHaveBeenCalledWith(ORG_ID, configId("cfg-1"));
  });

  it("loads the org's ciphers on init, to name the config's vault item", async () => {
    const { fixture, orgCiphersService } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    expect(orgCiphersService.load).toHaveBeenCalledWith(ORG_ID);
  });

  it("shows the vault item's name, not its id, under Credential", async () => {
    const { fixture, orgCiphersService } = setup({
      configId: configId("cfg-1"),
      existingConfig: loadedConfig({ cipherId: CIPHER_ID }),
      template: "real",
    });
    orgCiphersService.cipherNameById$.next(new Map([[CIPHER_ID, "Prod DB service account"]]));
    await fixture.whenStable();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain("Prod DB service account");
    expect(text).not.toContain(String(CIPHER_ID));
  });

  it("patches settingsForm from the loaded config", async () => {
    const { component, fixture } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    expect(component.settingsForm.controls.scheduleCron.value).toBe("0 0 0 * * ?");
  });

  /** The server takes the schedule and the account in one write. */
  it("sends the schedule and the account together on submit", async () => {
    const { component, fixture, rotationSdk } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    component.accountForm.controls.accountIdentity.setValue("svc_rotation");
    component.accountForm.controls.terminateSessions.setValue(true);

    await component.submitEdit();

    expect(rotationSdk.updateConfig).toHaveBeenCalledWith(
      ORG_ID,
      configId("cfg-1"),
      expect.objectContaining({
        accountIdentity: "svc_rotation",
        terminateSessions: true,
        scheduleCron: "0 0 0 * * ?",
      }),
    );
  });

  /** `updateConfig` replaces the blob wholesale; `cipherId`/`targetSystemId` are resent unedited. */
  it("resends the loaded config's cipherId and targetSystemId, unedited", async () => {
    const existingConfig = loadedConfig({ cipherId: CIPHER_ID, targetSystemId: TARGET_SYSTEM_ID });
    const { component, fixture, rotationSdk } = setup({
      configId: configId("cfg-1"),
      existingConfig,
    });
    await fixture.whenStable();
    component.accountForm.controls.accountIdentity.setValue("svc_rotation");

    await component.submitEdit();

    expect(rotationSdk.updateConfig).toHaveBeenCalledWith(
      ORG_ID,
      configId("cfg-1"),
      expect.objectContaining({ cipherId: CIPHER_ID, targetSystemId: TARGET_SYSTEM_ID }),
    );
  });

  /** Every field on the Configuration tab is part of `editForm`. */
  it("holds a changed schedule and account back until Save", async () => {
    const { component, fixture, rotationSdk } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();

    component.settingsForm.controls.rotateOnAccessEnd.setValue(true);
    component.accountForm.controls.terminateSessions.setValue(true);
    await fixture.whenStable();

    expect(rotationSdk.updateConfig).not.toHaveBeenCalled();

    await component.submitEdit();

    expect(rotationSdk.updateConfig).toHaveBeenCalledWith(
      ORG_ID,
      configId("cfg-1"),
      expect.objectContaining({ rotateOnAccessEnd: true, terminateSessions: true }),
    );
  });

  it("does not submit when either half of the form is invalid", async () => {
    const { component, fixture, rotationSdk } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    component.accountForm.controls.accountIdentity.setValue("");

    await component.submitEdit();

    expect(rotationSdk.updateConfig).not.toHaveBeenCalled();
  });

  it("locks the username and End active sessions while a job runs, but not the schedule", async () => {
    const existingConfig = loadedConfig({ hasActiveJob: true });
    const { component, fixture } = setup({ configId: configId("cfg-1"), existingConfig });
    await fixture.whenStable();
    expect(component.accountForm.controls.accountIdentity.disabled).toBe(true);
    expect(component.accountForm.controls.terminateSessions.disabled).toBe(true);
    expect(component.settingsForm.controls.scheduleCron.disabled).toBe(false);
    expect(component.settingsForm.controls.rotateOnAccessEnd.disabled).toBe(false);
  });

  describe("End active sessions saved on a target that no longer ends sessions", () => {
    function endsSessions(): RotationConfigDetailView {
      return loadedConfig({ sealed: rotationConfigSealedFields({ terminateSessions: true }) });
    }

    function customScriptTarget(supportsSessionTermination: boolean): TargetSystemView {
      return targetSystem({
        sealed: targetSystemSealedFields({
          kind: TargetSystemKind.CustomScript,
          supportsSessionTermination,
        }),
      });
    }

    it("shows the box unticked and saves false", async () => {
      const { component, fixture, rotationSdk } = setup({
        configId: configId("cfg-1"),
        existingConfig: endsSessions(),
        targetSystems: [customScriptTarget(false)],
      });
      await fixture.whenStable();

      expect(component.accountForm.controls.terminateSessions.value).toBe(false);
      expect(component.accountForm.controls.terminateSessions.disabled).toBe(true);

      await component.submitEdit();

      expect(rotationSdk.updateConfig).toHaveBeenCalledWith(
        ORG_ID,
        configId("cfg-1"),
        expect.objectContaining({ terminateSessions: false }),
      );
    });

    it("keeps it on for a target that still ends sessions", async () => {
      const { component, fixture, rotationSdk } = setup({
        configId: configId("cfg-1"),
        existingConfig: endsSessions(),
        targetSystems: [customScriptTarget(true)],
      });
      await fixture.whenStable();

      expect(component.accountForm.controls.terminateSessions.value).toBe(true);

      await component.submitEdit();

      expect(rotationSdk.updateConfig).toHaveBeenCalledWith(
        ORG_ID,
        configId("cfg-1"),
        expect.objectContaining({ terminateSessions: true }),
      );
    });

    it("keeps the saved value when the target isn't loaded", async () => {
      const { component, fixture, rotationSdk } = setup({
        configId: configId("cfg-1"),
        existingConfig: endsSessions(),
        targetSystems: [],
      });
      await fixture.whenStable();

      await component.submitEdit();

      expect(rotationSdk.updateConfig).toHaveBeenCalledWith(
        ORG_ID,
        configId("cfg-1"),
        expect.objectContaining({ terminateSessions: true }),
      );
    });
  });

  describe("an unverifiable config", () => {
    /** A rotation config always carries a blob, so a missing `sealed` always means "invalid". */
    function unverifiable(): RotationConfigDetailView {
      return rotationConfigDetail({
        config: unverifiableRotationConfig({ id: configId("cfg-1") }),
      });
    }

    it("flags configSealUnverified and leaves the account form at its defaults", async () => {
      const { component, fixture } = setup({
        configId: configId("cfg-1"),
        existingConfig: unverifiable(),
      });
      await fixture.whenStable();

      expect(component.configSealUnverified()).toBe(true);
      expect(component.accountForm.controls.accountIdentity.value).toBe("");
      expect(component.accountForm.controls.terminateSessions.value).toBe(false);
    });

    it("banners the integrity-check-failed content in the rendered page", async () => {
      const fixture = await renderPage({ existingConfig: unverifiable() });

      expect(fixture.nativeElement.textContent).toContain(
        "pamRotationConfigIntegrityCheckFailedContent",
      );
    });

    it("does not flag a verified config", async () => {
      const { component, fixture } = setup({ configId: configId("cfg-1") });
      await fixture.whenStable();

      expect(component.configSealUnverified()).toBe(false);
    });
  });

  describe("load error state", () => {
    async function renderFailedEdit() {
      const api = setup({ configId: configId("cfg-1"), template: "real", getConfigRejects: true });
      const nav = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
      await api.fixture.whenStable();
      api.fixture.detectChanges();
      return { ...api, nav };
    }

    it("stays on the page and reports the failure rather than bouncing to the list", async () => {
      const { fixture, toastService, nav } = await renderFailedEdit();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector("pam-rotation-load-error")).not.toBeNull();
      expect(el.textContent).toContain("pamRotationListLoadErrorTitle");
      expect(el.querySelector('[data-testid="rotation-config-edit-loading"]')).toBeNull();
      expect(nav).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("does not announce a failed read as loaded", async () => {
      const { fixture } = await renderFailedEdit();

      expect(
        (fixture.nativeElement as HTMLElement)
          .querySelector('[data-testid="rotation-loading-status"]')!
          .textContent?.trim(),
      ).toBe("");
    });

    it("re-reads the config from the error state, and shows it once it lands", async () => {
      const { fixture, component, rotationSdk } = await renderFailedEdit();
      rotationSdk.getConfig.mockResolvedValue(loadedConfig());

      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>("#rotation-load-error_button_retry")!
        .click();
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(rotationSdk.getConfig).toHaveBeenCalledTimes(2);
      expect(component.loadError()).toBeNull();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector("pam-rotation-load-error")).toBeNull();
      expect(el.querySelector("#rotation-config-edit_input_account-identity-edit")).not.toBeNull();
    });

    it("renders the config when the read lands first time", async () => {
      const fixture = await renderPage();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector("pam-rotation-load-error")).toBeNull();
      expect(el.querySelector("#rotation-config-edit_input_account-identity-edit")).not.toBeNull();
    });
  });

  it("removes the rotation config after confirmation", async () => {
    const { component, fixture, rotationSdk, dialogService } = setup({
      configId: configId("cfg-1"),
    });
    await fixture.whenStable();
    dialogService.openSimpleDialog.mockResolvedValue(true);

    await component.removeRotation();

    expect(rotationSdk.deleteConfig).toHaveBeenCalledWith(ORG_ID, configId("cfg-1"));
  });

  it("does not remove the rotation config when confirmation is canceled", async () => {
    const { component, fixture, rotationSdk, dialogService } = setup({
      configId: configId("cfg-1"),
    });
    await fixture.whenStable();
    dialogService.openSimpleDialog.mockResolvedValue(false);

    await component.removeRotation();

    expect(rotationSdk.deleteConfig).not.toHaveBeenCalled();
  });

  it("does not remove the rotation config while a job is in progress", async () => {
    const existingConfig = loadedConfig({ hasActiveJob: true });
    const { component, fixture, rotationSdk, dialogService } = setup({
      configId: configId("cfg-1"),
      existingConfig,
    });
    await fixture.whenStable();

    await component.removeRotation();

    expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
    expect(rotationSdk.deleteConfig).not.toHaveBeenCalled();
  });

  /** Without the three catch blocks, a refused write would fail silently. */
  describe("a refused write", () => {
    it("reports a refused save and leaves the page unsaved", async () => {
      const { component, fixture, rotationSdk, dialogService, toastService } = setup({
        configId: configId("cfg-1"),
      });
      await fixture.whenStable();
      rotationSdk.updateConfig.mockRejectedValue(new Error("boom"));
      component.accountForm.controls.accountIdentity.setValue("svc_rotation");

      await component.submitEdit();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
      await leaveThroughGuard(component);
      expect(dialogService.openSimpleDialog).toHaveBeenCalled();
    });

    it("reports a refused removal and stays on the page", async () => {
      const { component, fixture, rotationSdk, dialogService, toastService } = setup({
        configId: configId("cfg-1"),
      });
      await fixture.whenStable();
      dialogService.openSimpleDialog.mockResolvedValue(true);
      rotationSdk.deleteConfig.mockRejectedValue(new Error("in flight"));
      const nav = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);

      await component.removeRotation();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        message: "pamRotationConfigRemoveFailed",
      });
      expect(nav).not.toHaveBeenCalled();
    });
  });

  describe("cancel", () => {
    // The router runs the route's guard on the way out; that is where Cancel is asked about.
    it("leaves by the list route, asking once on the way", async () => {
      const { component, fixture, dialogService } = setup({ configId: configId("cfg-1") });
      await fixture.whenStable();
      component.accountForm.controls.accountIdentity.setValue("svc_rotation");
      dialogService.openSimpleDialog.mockResolvedValue(true);
      const nav = jest
        .spyOn(TestBed.inject(Router), "navigate")
        .mockImplementation(() => leaveThroughGuard(component));

      await component.cancel();

      expect(nav).toHaveBeenCalledWith([
        "/organizations",
        ORG_ID,
        "pam",
        "rotation",
        "managed-credentials",
      ]);
      await expect(nav.mock.results[0].value).resolves.toBe(true);
      expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(1);
    });

    it("stays on the page when the discard is declined", async () => {
      const { component, fixture, dialogService } = setup({ configId: configId("cfg-1") });
      await fixture.whenStable();
      component.accountForm.controls.accountIdentity.setValue("svc_rotation");
      dialogService.openSimpleDialog.mockResolvedValue(false);
      const nav = jest
        .spyOn(TestBed.inject(Router), "navigate")
        .mockImplementation(() => leaveThroughGuard(component));

      await component.cancel();

      await expect(nav.mock.results[0].value).resolves.toBe(false);
      expect(component.accountForm.controls.accountIdentity.value).toBe("svc_rotation");
    });
  });
});

describe("RotationConfigEditComponent: unsaved changes", () => {
  const DISCARD_DIALOG = {
    title: { key: "discardEditsTitle" },
    content: { key: "discardEditsConfirmation" },
    acceptButtonText: { key: "discardEdits" },
    cancelButtonText: { key: "backToEditing" },
    type: "danger",
    hideIcon: true,
  };

  it("leaves an untouched create form without asking", async () => {
    const { component, fixture, dialogService } = setup();
    await fixture.whenStable();

    await expect(leaveThroughGuard(component)).resolves.toBe(true);
    expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
  });

  /**
   * `savedValue` holds no snapshot until `initialize()` settles, so a bare comparison would treat
   * the form's defaults as unsaved input.
   */
  describe("while the page is still loading", () => {
    it("leaves an edit page mid-load without asking", async () => {
      const { component, fixture, dialogService } = setup({ configId: configId("cfg-1") });

      expect(component.loading()).toBe(true);
      await expect(leaveThroughGuard(component)).resolves.toBe(true);
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();

      await fixture.whenStable();
    });

    it("leaves a create page mid-load without asking", async () => {
      const { component, fixture, dialogService } = setup();

      expect(component.loading()).toBe(true);
      await expect(leaveThroughGuard(component)).resolves.toBe(true);
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();

      await fixture.whenStable();
    });

    /** The short-circuit must lift with the load, not suppress the prompt for the page's life. */
    it("asks again once the load has settled and the operator has edited", async () => {
      const { component, fixture, dialogService } = setup({ configId: configId("cfg-1") });

      await expect(leaveThroughGuard(component)).resolves.toBe(true);

      await fixture.whenStable();
      component.accountForm.controls.accountIdentity.setValue("svc_rotation");

      await expect(leaveThroughGuard(component)).resolves.toBe(true);
      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(DISCARD_DIALOG);
    });
  });

  it("leaves a create form the schedule editor only re-emitted into without asking", async () => {
    const { component, fixture, dialogService } = setup();
    await fixture.whenStable();
    component.createForm.controls.scheduleCron.setValue(null);
    component.createForm.controls.scheduleCron.markAsDirty();

    await expect(leaveThroughGuard(component)).resolves.toBe(true);
    expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
  });

  it("leaves an edit form the schedule editor only re-emitted into without asking", async () => {
    const { component, fixture, dialogService } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    component.settingsForm.controls.scheduleCron.setValue("0 0 0 * * ?");
    component.settingsForm.controls.scheduleCron.markAsDirty();

    await expect(leaveThroughGuard(component)).resolves.toBe(true);
    expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
  });

  it("asks about a changed schedule", async () => {
    const { component, fixture, dialogService } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    component.settingsForm.controls.scheduleCron.setValue("0 0 */4 * * ?");

    await expect(leaveThroughGuard(component)).resolves.toBe(true);
    expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(DISCARD_DIALOG);
  });

  it("still asks on the History tab when holding an edit", async () => {
    const { component, fixture, dialogService } = setup({
      configId: configId("cfg-1"),
      tab: "history",
    });
    await fixture.whenStable();
    component.accountForm.controls.accountIdentity.setValue("svc_rotation");

    expect(component.unsavedChanges()).toBe(true);
    await leaveThroughGuard(component);
    expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(DISCARD_DIALOG);
  });

  it("does not ask once an edit is reverted", async () => {
    const { component, fixture, dialogService } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    const original = component.accountForm.controls.accountIdentity.value;
    component.accountForm.controls.accountIdentity.setValue("svc_rotation");
    expect(component.unsavedChanges()).toBe(true);
    component.accountForm.controls.accountIdentity.setValue(original);

    expect(component.unsavedChanges()).toBe(false);
    await expect(leaveThroughGuard(component)).resolves.toBe(true);
    expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
  });

  it("asks about an abandoned new managed credential", async () => {
    const { component, fixture, dialogService } = setup();
    await fixture.whenStable();
    component.createForm.controls.accountIdentity.setValue("admin@example.com");

    await expect(leaveThroughGuard(component)).resolves.toBe(true);
    expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(DISCARD_DIALOG);
  });

  it("asks about unsaved edits made in either card", async () => {
    const { component, fixture, dialogService } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    component.accountForm.controls.accountIdentity.setValue("svc_rotation");

    await expect(leaveThroughGuard(component)).resolves.toBe(true);
    expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(DISCARD_DIALOG);
  });

  it("stays on the page when the operator keeps editing", async () => {
    const { component, fixture, dialogService } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    dialogService.openSimpleDialog.mockResolvedValue(false);
    component.accountForm.controls.accountIdentity.setValue("svc_rotation");

    await expect(leaveThroughGuard(component)).resolves.toBe(false);
  });

  it("does not ask after a successful save", async () => {
    const { component, fixture, dialogService } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    component.accountForm.controls.accountIdentity.setValue("svc_rotation");

    await component.submitEdit();

    await expect(leaveThroughGuard(component)).resolves.toBe(true);
    expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
  });

  it("does not ask again after the credential is removed", async () => {
    const { component, fixture, dialogService } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();
    component.accountForm.controls.accountIdentity.setValue("svc_rotation");

    await component.removeRotation();

    await expect(leaveThroughGuard(component)).resolves.toBe(true);
    expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(1);
  });
});

describe("RotationConfigEditComponent: tabs", () => {
  it("opens on Configuration by default", async () => {
    const { component, fixture } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();

    expect(component.activeTab()).toBe("configuration");
  });

  it("reads the open tab from the route", async () => {
    const { component, fixture } = setup({ configId: configId("cfg-1"), tab: "history" });
    await fixture.whenStable();

    expect(component.activeTab()).toBe("history");
  });

  it("falls back to Configuration for a tab segment it does not know", async () => {
    const { component, fixture } = setup({ configId: configId("cfg-1"), tab: "nonsense" });
    await fixture.whenStable();

    expect(component.activeTab()).toBe("configuration");
  });

  it("routes each tab to a URL of its own", async () => {
    const { component, fixture } = setup({ configId: configId("cfg-1") });
    await fixture.whenStable();

    const base = ["/organizations", ORG_ID, "pam", "rotation", "managed-credentials"];
    expect(component.configurationTabRoute).toEqual([...base, configId("cfg-1"), "configuration"]);
    expect(component.historyTabRoute).toEqual([...base, configId("cfg-1"), "history"]);
  });

  it("leaves for the list by its absolute route, which the extra tab segment would break", async () => {
    const { component, fixture } = setup({ configId: configId("cfg-1"), tab: "history" });
    await fixture.whenStable();
    const nav = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);

    await component.removeRotation();

    expect(nav).toHaveBeenCalledWith([
      "/organizations",
      ORG_ID,
      "pam",
      "rotation",
      "managed-credentials",
    ]);
  });
});

/**
 * Resolves the page's tab links against the real route table, with its pages stubbed, since
 * nothing the page renders would catch a missing `:tab` layer.
 */
describe("RotationConfigEditComponent: tab routes", () => {
  @Component({
    template: "",
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
  })
  class StubComponent {}

  // Drops route providers and guards, so only the paths under test remain.
  const pathsOnly = (config: Routes): Routes =>
    config.map((route): Route => ({
      ...route,
      providers: undefined,
      canDeactivate: undefined,
      ...(route.component ? { component: StubComponent } : {}),
      ...(route.children ? { children: pathsOnly(route.children) } : {}),
    }));

  const CONFIG_ID = String(configId("cfg-1"));
  const ROTATION_URL = `/organizations/${ORG_ID}/pam/rotation`;

  const tabLink = (...rest: string[]) =>
    rotationLink(ORG_ID, ROTATION_TABS.managedCredentials, CONFIG_ID, ...rest);

  const tabUrl = (tab: string) =>
    `${ROTATION_URL}/${ROTATION_TABS.managedCredentials}/${CONFIG_ID}/${tab}`;

  let router: Router;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: "organizations/:organizationId/pam/rotation",
            children: pathsOnly(rotationRoutes),
          },
        ]),
      ],
    });
    router = TestBed.inject(Router);
    await RouterTestingHarness.create();
  });

  it("resolves the Configuration tab link", async () => {
    expect(await router.navigate(tabLink("configuration"))).toBe(true);
    expect(router.url).toBe(tabUrl("configuration"));
  });

  it("resolves the History tab link", async () => {
    expect(await router.navigate(tabLink("history"))).toBe(true);
    expect(router.url).toBe(tabUrl("history"));
  });

  it("sends an edit URL with no tab segment to Configuration", async () => {
    await router.navigate(tabLink());

    expect(router.url).toBe(tabUrl("configuration"));
  });

  /** An unknown segment is the page's to interpret, as `activeTab` does, rather than a dead URL. */
  it("resolves a tab segment the page does not know", async () => {
    expect(await router.navigate(tabLink("nonsense"))).toBe(true);
  });

  it("leaves the create page on its own literal path", async () => {
    await router.navigate(rotationLink(ORG_ID, ROTATION_TABS.managedCredentials, "new"));

    expect(router.url).toBe(`${ROTATION_URL}/${ROTATION_TABS.managedCredentials}/new`);
  });
});

describe("RotationConfigEditComponent: action row", () => {
  it("leaves Remove from rotation out of the form, to the header menu", async () => {
    const fixture = await renderPage();

    expect(actionButton(fixture, "save")).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector("form #rotation-config-edit_button_delete"),
    ).toBeNull();
  });

  it("offers neither Save nor Delete on the History tab", async () => {
    const fixture = await renderPage({ tab: "history" });

    expect(fixture.nativeElement.querySelector("form")).toBeNull();
    expect(actionButton(fixture, "save")).toBeNull();
    expect(actionButton(fixture, "delete")).toBeNull();
  });

  it("disables Save while a rotation job is in flight, since the server refuses the update", async () => {
    const fixture = await renderPage({ existingConfig: loadedConfig({ hasActiveJob: true }) });

    const save = fixture.debugElement.query(By.css("#rotation-config-edit_button_save"));
    expect(save.componentInstance.disabled()).toBe(true);
  });

  it("keeps Save live while no job is running", async () => {
    const fixture = await renderPage();

    const save = fixture.debugElement.query(By.css("#rotation-config-edit_button_save"));
    expect(save.componentInstance.disabled()).toBe(false);
  });
});

describe("RotationConfigEditComponent: loading skeleton", () => {
  /** The page mid-load: `setup` renders before the config read resolves. */
  function renderLoading(options: SetupOptions = {}) {
    const { fixture } = setup({ configId: configId("cfg-1"), template: "real", ...options });
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  async function settle(fixture: ComponentFixture<RotationConfigEditComponent>) {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it("stands skeleton fields in for the form, inside the real card furniture", () => {
    const { el } = renderLoading();
    const loading = el.querySelector('[data-testid="rotation-config-edit-loading"]');

    expect(el.querySelector("bit-spinner")).toBeNull();
    expect(loading).not.toBeNull();
    expect(loading!.querySelector("bit-skeleton")).not.toBeNull();
    expect(loading!.textContent).toContain("pamRotationConfigCreateHeading");
    expect(loading!.textContent).toContain("pamRotationConfigTriggersHeading");
    expect(loading!.textContent).toContain("pamRotationConfigAfterRotationHeading");
    expect(el.querySelector("form")).toBeNull();
  });

  it("draws the skeleton from the first render, beside the page's own chrome", () => {
    const { el } = renderLoading();

    expect(
      el.querySelector('[data-testid="rotation-config-edit-loading"] bit-skeleton'),
    ).not.toBeNull();
    expect(el.querySelector('bit-breadcrumbs[slot="breadcrumbs"]')).not.toBeNull();
  });

  it("keeps the placeholder itself out of the accessibility tree", () => {
    const { el } = renderLoading();

    expect(
      el.querySelector('[data-testid="rotation-config-edit-loading"]')!.getAttribute("aria-hidden"),
    ).toBe("true");
  });

  it("mirrors the history table instead when the history tab is the one loading", () => {
    const { el } = renderLoading({ tab: "history" });
    const loading = el.querySelector('[data-testid="rotation-config-edit-loading"]');

    expect(loading!.querySelector("app-rotation-history-skeleton")).not.toBeNull();
    expect(loading!.textContent).toContain("pamRotationHistoryColumnResult");
    expect(loading!.textContent).not.toContain("pamRotationConfigAccountHeading");
  });

  it("shows the create page's own fields when there is no config to read", () => {
    const { fixture } = setup({ template: "real" });
    const el = fixture.nativeElement as HTMLElement;
    const loading = el.querySelector('[data-testid="rotation-config-edit-loading"]');

    expect(loading).not.toBeNull();
    expect(loading!.textContent).toContain("pamRotationConfigCreateHeading");
    expect(loading!.textContent).not.toContain("pamRotationConfigDetailsHeading");
  });

  it("announces the load from a live region, then the arrival", async () => {
    const { fixture, el } = renderLoading();

    const status = el.querySelector('[data-testid="rotation-loading-status"]');
    expect(status!.getAttribute("role")).toBe("status");
    expect(status!.getAttribute("aria-live")).toBe("polite");
    expect(status!.textContent).toContain("loading");

    await settle(fixture);

    expect(el.querySelector('[data-testid="rotation-loading-status"]')!.textContent).toContain(
      "pamRotationPageLoaded",
    );
  });

  it("replaces the skeleton with the real form as soon as the config lands", async () => {
    const { fixture, el } = renderLoading();

    await settle(fixture);

    expect(el.querySelector('[data-testid="rotation-config-edit-loading"]')).toBeNull();
    expect(el.querySelector("bit-skeleton")).toBeNull();
    expect(el.querySelector("form")).not.toBeNull();
  });
});

describe("RotationConfigEditComponent: managed credential detail", () => {
  const connected = () =>
    accessConnector({ name: "East datacenter", assignedTargetSystemIds: [TARGET_SYSTEM_ID] });
  const disconnected = () =>
    accessConnector({
      name: "West datacenter",
      isConnected: false,
      assignedTargetSystemIds: [TARGET_SYSTEM_ID],
    });

  function text(fixture: ComponentFixture<RotationConfigEditComponent>, selector: string) {
    return fixture.nativeElement.querySelector(selector)?.textContent?.trim();
  }

  function headerButtons(fixture: ComponentFixture<RotationConfigEditComponent>): string[] {
    const buttons: HTMLElement[] = Array.from(
      fixture.nativeElement.querySelectorAll("bit-header button[id]"),
    );
    return buttons.map((b) => b.id.replace("rotation-config-edit_button_", ""));
  }

  describe("the title", () => {
    it("is the vault item's name, not the page's old title", async () => {
      const { component, fixture } = setup({ configId: configId("cfg-1") });
      await fixture.whenStable();
      expect(component.titleText()).toBe("Splunk forwarder account");
    });

    it("stays empty rather than showing the cipher id while loading", async () => {
      const { component } = setup({ configId: configId("cfg-1"), ciphers: [] });
      expect(component.titleText()).toBe("");
    });
  });

  describe("a vault item the org list cannot name", () => {
    it("falls back to the cipher id once loaded, so the title is never blank", async () => {
      const { component, fixture } = setup({ configId: configId("cfg-1"), ciphers: [] });
      await fixture.whenStable();
      expect(component.vaultItemName()).toBe(String(CIPHER_ID));
      expect(component.titleText()).toBe(String(CIPHER_ID));
    });

    it("falls through an empty name", async () => {
      const { component, fixture, orgCiphersService } = setup({
        configId: configId("cfg-1"),
        ciphers: [],
      });
      orgCiphersService.cipherNameById$.next(new Map([[CIPHER_ID, ""]]));
      await fixture.whenStable();
      expect(component.vaultItemName()).toBe(String(CIPHER_ID));
    });
  });

  describe("the credential details card", () => {
    it("names the vault item and its shared folders, never the cipher id", async () => {
      const collectionId = "9f1c6f58-4a3b-4cde-8d3a-2c1f6b5a7e10";
      const fixture = await renderPage({
        ciphers: [vaultItem({ collectionIds: [collectionId] })],
        collections: [{ id: collectionId, name: "Security" } as unknown as CollectionAdminView],
      });
      expect(text(fixture, "#rotation-config-edit_text_vault-item")).toBe(
        "Splunk forwarder account",
      );
      expect(text(fixture, "#rotation-config-edit_text_shared-folder")).toBe("Security");
      expect(fixture.nativeElement.textContent).not.toContain(CIPHER_ID);
    });

    it("says none for a vault item in no shared folder", async () => {
      const fixture = await renderPage();
      expect(text(fixture, "#rotation-config-edit_text_shared-folder")).toBe(
        "pamRotationDetailNone",
      );
    });

    it("lists the target's connectors with their state and a caption", async () => {
      const fixture = await renderPage({ connectors: [connected(), disconnected()] });
      const items = fixture.nativeElement.querySelectorAll(
        '[data-testid="rotation-config-edit-connector"]',
      );
      expect(items).toHaveLength(2);
      expect(items[0].textContent).toContain("East datacenter");
      expect(items[0].textContent).toContain("pamAccessConnectorConnected");
      expect(items[1].textContent).toContain("pamAccessConnectorDisconnected");
      expect(items[0].querySelector("bit-icon-tile").getAttribute("icon")).toBe(
        "bwi-access-connector",
      );
      expect(text(fixture, "#rotation-config-edit_connectors")).toContain(
        "pamRotationDetailConnectorsHint",
      );
    });

    it("says none, with no caption, when no connector is assigned", async () => {
      const fixture = await renderPage({ connectors: [] });
      const row = text(fixture, "#rotation-config-edit_connectors")!;
      expect(row).toContain("pamRotationDetailNone");
      expect(row).not.toContain("pamRotationDetailConnectorsHint");
    });

    it("leaves the connectors row out for a manual credential", async () => {
      const fixture = await renderPage({
        existingConfig: loadedConfig({ targetSystemMethod: "manual" }),
      });
      expect(fixture.nativeElement.querySelector("#rotation-config-edit_connectors")).toBeNull();
    });
  });

  describe("the header actions", () => {
    function headerMenuItems(fixture: ComponentFixture<RotationConfigEditComponent>): string[] {
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>("#rotation-config-edit_button_options")!
        .click();
      fixture.detectChanges();
      const panels = document.querySelectorAll<HTMLElement>(".bit-menu-panel");
      return Array.from(
        panels[panels.length - 1].querySelectorAll<HTMLElement>("[bitmenuitem]"),
      ).map((item) => item.id.replace("rotation-config-edit_button_", ""));
    }

    function menuItem(id: string): HTMLElement | null {
      return document.querySelector(`#rotation-config-edit_button_${id}`);
    }

    it("leads with Rotate now beside the menu for an active automatic credential", async () => {
      const fixture = await renderPage({ connectors: [connected()] });
      expect(headerButtons(fixture)).toEqual(["rotate-now", "options"]);
      expect(headerMenuItems(fixture)).toEqual(["pause", "delete"]);
    });

    it("keeps only the menu while paused, with Rotate now locked and Resume rotation live", async () => {
      const fixture = await renderPage({
        connectors: [connected()],
        existingConfig: loadedConfig({ enabled: false }),
        description: rotationConfigDescription({
          actions: rotationConfigActions({ canRotateNow: false, canPause: false, canResume: true }),
        }),
      });
      expect(headerButtons(fixture)).toEqual(["options"]);
      expect(headerMenuItems(fixture)).toEqual(["rotate-now-locked", "resume", "delete"]);
      const locked = menuItem("rotate-now-locked")!;
      expect(locked.getAttribute("aria-disabled")).toBe("true");
      expect(locked.getAttribute("aria-describedby")).toBe(
        "rotation-config-edit_reason_rotate-now",
      );
      expect(locked.textContent).toContain("pamRotationConfigRotateNowPaused");
    });

    it("offers Mark as rotated beside a menu holding only Remove for a manual credential", async () => {
      const fixture = await renderPage({
        existingConfig: loadedConfig({ targetSystemMethod: "manual" }),
        description: rotationConfigDescription({
          actions: rotationConfigActions({ canRotateNow: false, canRecordManual: true }),
        }),
      });
      expect(headerButtons(fixture)).toEqual(["mark-rotated", "options"]);
      expect(headerMenuItems(fixture)).toEqual(["delete"]);
      expect(fixture.nativeElement.querySelector("bit-menu-divider")).toBeNull();
    });

    it("locks Rotate now and Remove while a job runs, but leaves Pause available", async () => {
      const fixture = await renderPage({
        connectors: [connected()],
        existingConfig: loadedConfig({ hasActiveJob: true }),
      });
      expect(headerButtons(fixture)).toEqual(["options"]);
      expect(headerMenuItems(fixture)).toEqual(["rotate-now-locked", "pause", "delete-locked"]);
      expect(menuItem("rotate-now-locked")!.textContent).toContain(
        "pamRotationConfigRotateNowInProgress",
      );
      const remove = menuItem("delete-locked")!;
      expect(remove.getAttribute("aria-disabled")).toBe("true");
      expect(remove.textContent).toContain("pamRotationConfigRemoveLockedReason");
    });

    it("moves Rotate now into the menu, locked, when the target has no connected connector", async () => {
      const fixture = await renderPage({ connectors: [] });
      expect(headerButtons(fixture)).toEqual(["options"]);
      headerMenuItems(fixture);
      expect(menuItem("rotate-now-locked")!.textContent).toContain(
        "pamRotationConfigRotateNowNotConnected",
      );
    });

    it("removes from rotation through the menu", async () => {
      const fixture = await renderPage({ connectors: [connected()] });
      const remove = jest.spyOn(fixture.componentInstance, "removeRotation" as never);
      headerMenuItems(fixture);
      menuItem("delete")!.click();
      expect(remove).toHaveBeenCalled();
    });

    it("leaves the History tab's header without actions", async () => {
      const fixture = await renderPage({ tab: "history", connectors: [connected()] });
      expect(headerButtons(fixture)).toEqual([]);
    });
  });

  describe("the actions", () => {
    it("pauses, says so, and re-reads the config", async () => {
      const { component, fixture, rotationSdk, toastService } = setup({
        configId: configId("cfg-1"),
      });
      await fixture.whenStable();
      await component.pause();
      expect(rotationSdk.pauseConfig).toHaveBeenCalledWith(ORG_ID, configId("cfg-1"));
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "pamRotationConfigPauseSuccess",
      });
      expect(rotationSdk.getConfig).toHaveBeenCalledTimes(2);
    });

    it("does not pause when the confirmation is declined", async () => {
      const { component, fixture, rotationSdk, dialogService } = setup({
        configId: configId("cfg-1"),
      });
      await fixture.whenStable();
      dialogService.openSimpleDialog.mockResolvedValueOnce(false);
      await component.pause();
      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({ content: { key: "pamRotationConfigPauseContent" } }),
      );
      expect(rotationSdk.pauseConfig).not.toHaveBeenCalled();
    });

    it("resumes without a dialog", async () => {
      const { component, fixture, rotationSdk, toastService, dialogService } = setup({
        configId: configId("cfg-1"),
      });
      await fixture.whenStable();
      await component.resume();
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
      expect(rotationSdk.resumeConfig).toHaveBeenCalledWith(ORG_ID, configId("cfg-1"));
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "pamRotationConfigResumeSuccess",
      });
    });

    it("rotates now", async () => {
      const { component, fixture, rotationSdk } = setup({ configId: configId("cfg-1") });
      await fixture.whenStable();
      await component.rotateNow();
      expect(rotationSdk.rotateNow).toHaveBeenCalledWith(ORG_ID, configId("cfg-1"));
    });

    it("does not rotate now when the sign-out confirmation is declined", async () => {
      const { component, fixture, rotationSdk, dialogService } = setup({
        configId: configId("cfg-1"),
        existingConfig: loadedConfig({
          sealed: rotationConfigSealedFields({
            accountIdentity: "admin@example.com",
            terminateSessions: true,
          }),
        }),
      });
      await fixture.whenStable();
      dialogService.openSimpleDialog.mockResolvedValueOnce(false);
      await component.rotateNow();
      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({ content: { key: "pamRotationConfigRotateNowConfirmContent" } }),
      );
      expect(rotationSdk.rotateNow).not.toHaveBeenCalled();
    });

    it("asks before rotating now when the saved config ends sessions, despite an unsaved untick", async () => {
      const { component, fixture, rotationSdk, dialogService } = setup({
        configId: configId("cfg-1"),
        existingConfig: loadedConfig({
          sealed: rotationConfigSealedFields({
            accountIdentity: "admin@example.com",
            terminateSessions: true,
          }),
        }),
      });
      await fixture.whenStable();
      component.accountForm.controls.terminateSessions.setValue(false);
      dialogService.openSimpleDialog.mockResolvedValueOnce(false);
      await component.rotateNow();
      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({ content: { key: "pamRotationConfigRotateNowConfirmContent" } }),
      );
      expect(rotationSdk.rotateNow).not.toHaveBeenCalled();
    });

    it("rotates now without asking when the saved config keeps sessions, despite an unsaved tick", async () => {
      const { component, fixture, rotationSdk, dialogService } = setup({
        configId: configId("cfg-1"),
      });
      await fixture.whenStable();
      component.accountForm.controls.terminateSessions.setValue(true);
      await component.rotateNow();
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
      expect(rotationSdk.rotateNow).toHaveBeenCalledWith(ORG_ID, configId("cfg-1"));
    });

    it("records a manual rotation only once the confirmation is accepted", async () => {
      const { component, fixture, rotationSdk, dialogService } = setup({
        configId: configId("cfg-1"),
      });
      await fixture.whenStable();
      dialogService.openSimpleDialog.mockResolvedValueOnce(false);
      await component.markRotated();
      expect(rotationSdk.recordManualRotation).not.toHaveBeenCalled();

      await component.markRotated();
      expect(rotationSdk.recordManualRotation).toHaveBeenCalledWith(ORG_ID, configId("cfg-1"));
    });

    it("reports a refused action through a toast", async () => {
      const { component, fixture, rotationSdk, toastService } = setup({
        configId: configId("cfg-1"),
      });
      await fixture.whenStable();
      rotationSdk.rotateNow.mockRejectedValue(new Error("boom"));
      await component.rotateNow();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
    });
  });

  describe("the status callout", () => {
    const callout = (fixture: ComponentFixture<RotationConfigEditComponent>) =>
      fixture.nativeElement.querySelector("#rotation-config-edit_callout_status");

    it("shows nothing for an active credential", async () => {
      const fixture = await renderPage({ connectors: [connected()] });
      expect(callout(fixture)).toBeNull();
    });

    it.each(["configuration", "history"])(
      "explains a paused credential on the %s tab",
      async (tab) => {
        const fixture = await renderPage({
          tab,
          connectors: [connected()],
          existingConfig: loadedConfig({ enabled: false }),
        });
        expect(callout(fixture).textContent).toContain("pamRotationDetailCalloutPaused");
      },
    );

    it("offers to assign a connector when none is assigned, in the warning outline style", async () => {
      const fixture = await renderPage({ connectors: [] });
      expect(callout(fixture).textContent).toContain("pamRotationDetailCalloutNoConnector");
      const button = fixture.nativeElement.querySelector(
        "#rotation-config-edit_button_assign-connector",
      );
      expect(button).not.toBeNull();
      expect(button.classList).toContain("tw-border-border-warning");
    });

    it("offers to view the connectors when none is connected", async () => {
      const fixture = await renderPage({ connectors: [disconnected()] });
      expect(callout(fixture).textContent).toContain("pamRotationDetailCalloutDisconnected");
      expect(
        fixture.nativeElement.querySelector("#rotation-config-edit_button_view-connectors"),
      ).not.toBeNull();
    });

    it("bolds Rotate now in the timed-out callout, which has no button", async () => {
      const fixture = await renderPage({
        connectors: [connected()],
        existingConfig: {
          ...loadedConfig(),
          jobs: [rotationJob({ status: "timed_out", createdAt: "2026-02-01T00:00:00Z" })],
        },
      });
      expect(callout(fixture).querySelector("strong").textContent).toBe(
        "pamRotationConfigRotateNow",
      );
      expect(callout(fixture).querySelector("button")).toBeNull();
    });

    it("warns that a manual credential is due", async () => {
      const fixture = await renderPage({
        existingConfig: loadedConfig({
          targetSystemMethod: "manual",
          awaitingManualRotation: true,
          nextRotationAt: "2026-01-01T00:00:00Z",
        }),
      });
      expect(callout(fixture).textContent).toContain("pamRotationDetailCalloutDue");
    });

    const running = (attempts: RotationJob["attempts"]) => ({
      ...loadedConfig({ hasActiveJob: true }),
      jobs: [rotationJob({ status: "claimed", attempts })],
    });

    it("shows no retry callout while the first attempt is still running", async () => {
      const fixture = await renderPage({
        connectors: [connected()],
        existingConfig: running([rotationAttempt({ status: "executing" })]),
      });
      expect(callout(fixture)).toBeNull();
    });

    it("says a retry is under way once an attempt has failed", async () => {
      const fixture = await renderPage({
        connectors: [connected()],
        existingConfig: running([
          rotationAttempt({ status: "errored" }),
          rotationAttempt({ status: "executing" }),
        ]),
      });
      expect(callout(fixture).textContent).toContain("pamRotationDetailCalloutRetrying");
    });

    it("opens the target system's page to assign a connector, set to return here", async () => {
      const { component, fixture, rotationSdk } = setup({ configId: configId("cfg-1") });
      await fixture.whenStable();
      const nav = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);

      await component.assignConnector();

      expect(nav).toHaveBeenCalledWith(
        rotationLink(ORG_ID, ROTATION_TABS.targetSystems, uuidAsString(TARGET_SYSTEM_ID)),
        {
          queryParams: {
            [THEN_QUERY_PARAM]: THEN_CREDENTIAL,
            [CONFIG_QUERY_PARAM]: uuidAsString(configId("cfg-1")),
          },
        },
      );
      expect(rotationSdk.assignTarget).not.toHaveBeenCalled();
    });

    it("leaves unsaved edits unsaved, so the route's guard asks before discarding them", async () => {
      const { component, fixture } = setup({ configId: configId("cfg-1") });
      await fixture.whenStable();
      jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
      component.accountForm.controls.accountIdentity.setValue("svc_rotation");

      await component.assignConnector();

      expect(component.unsavedChanges()).toBe(true);
    });

    it("goes to the connectors tab for the target", async () => {
      const { component, fixture } = setup({ configId: configId("cfg-1") });
      await fixture.whenStable();
      const nav = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
      await component.viewConnectors();
      expect(nav).toHaveBeenCalledWith(rotationLink(ORG_ID, ROTATION_TABS.accessConnectors), {
        queryParams: { targetSystemId: TARGET_SYSTEM_ID },
      });
    });
  });

  describe("the header slots", () => {
    it("projects the badge and tabs into their own slots, not the actions container", async () => {
      const fixture = await renderPage({ connectors: [connected()] });
      const el: HTMLElement = fixture.nativeElement;
      const actions = el.querySelector("#rotation-config-edit_button_rotate-now")?.parentElement;
      const badge = el.querySelector("#rotation-config-edit_badge_status");
      const tabs = el.querySelector("bit-tab-nav-bar");

      expect(actions).toBeTruthy();
      expect(badge).toBeTruthy();
      expect(tabs).toBeTruthy();
      expect(actions!.contains(badge)).toBe(false);
      expect(actions!.contains(tabs)).toBe(false);
      expect(tabs!.closest("[data-tabs]")).toBeTruthy();
    });
  });

  describe("the status badge", () => {
    it("reads Active for an idle credential on a connected target", async () => {
      const fixture = await renderPage({ connectors: [connected()] });
      expect(text(fixture, "#rotation-config-edit_badge_status")).toBe("active");
    });

    it("reads Not connected without a connector", async () => {
      const fixture = await renderPage({ connectors: [] });
      expect(text(fixture, "#rotation-config-edit_badge_status")).toBe(
        "pamRotationConfigStatusNotConnected",
      );
    });
  });

  describe("the rotation triggers card", () => {
    it("says Never and None for a credential that has not rotated and has nothing queued", async () => {
      const fixture = await renderPage({ connectors: [connected()] });
      expect(text(fixture, "#rotation-config-edit_text_last-rotated")).toBe(
        "pamRotationConfigNeverRotated",
      );
      expect(text(fixture, "#rotation-config-edit_text_next-rotation")).toBe(
        "pamRotationDetailNone",
      );
    });

    it("formats the dates as timestamps", async () => {
      const lastRotationAt = new Date(2026, 8, 19, 19, 0).toISOString();
      const nextRotationAt = new Date(2026, 9, 8, 13, 12).toISOString();
      const fixture = await renderPage({
        connectors: [connected()],
        existingConfig: loadedConfig({ lastRotationAt, nextRotationAt }),
      });
      expect(text(fixture, "#rotation-config-edit_text_last-rotated")).toBe(
        "Sept 19, 2026, 7:00 PM",
      );
      expect(text(fixture, "#rotation-config-edit_text_next-rotation")).toBe(
        "Oct 8, 2026, 1:12 PM",
      );
    });

    it("says in progress while a job runs", async () => {
      const fixture = await renderPage({
        connectors: [connected()],
        existingConfig: loadedConfig({
          hasActiveJob: true,
          nextRotationAt: "2026-10-08T13:12:00Z",
        }),
      });
      expect(text(fixture, "#rotation-config-edit_text_next-rotation")).toBe(
        "pamRotationAttemptInProgress",
      );
    });

    it("disables both checkboxes for a manual credential", async () => {
      const { component, fixture } = setup({
        configId: configId("cfg-1"),
        existingConfig: loadedConfig({ targetSystemMethod: "manual" }),
      });
      await fixture.whenStable();
      expect(component.settingsForm.controls.rotateOnAccessEnd.disabled).toBe(true);
      expect(component.accountForm.controls.terminateSessions.disabled).toBe(true);
    });

    it("enables End active sessions only for a target that can terminate sessions", async () => {
      const supported = setup({ configId: configId("cfg-1") });
      await supported.fixture.whenStable();
      expect(supported.component.accountForm.controls.terminateSessions.disabled).toBe(false);
      TestBed.resetTestingModule();

      const unsupported = setup({
        configId: configId("cfg-1"),
        targetSystems: [
          targetSystem({ sealed: targetSystemSealedFields({ supportsSessionTermination: false }) }),
        ],
      });
      await unsupported.fixture.whenStable();
      expect(unsupported.component.accountForm.controls.terminateSessions.disabled).toBe(true);
    });
  });

  describe("the username hint", () => {
    it.each([
      ["entra", "pamRotationDetailUsernameHintEntra"],
      ["custom_script", "pamRotationDetailUsernameHintCustomScript"],
      ["database", "pamRotationDetailUsernameHintDatabase"],
      ["host_local_admin", "pamRotationDetailUsernameHintHost"],
      ["active_directory", "pamRotationDetailUsernameHintDefault"],
      ["unknown", "pamRotationDetailUsernameHintDefault"],
    ] as const)("follows a %s target", async (kind, key) => {
      const fixture = await renderPage({
        targetSystems: [targetSystem({ sealed: targetSystemSealedFields({ kind }) })],
      });
      const component = fixture.componentInstance as unknown as { usernameHintKey: () => string };
      expect(component.usernameHintKey()).toBe(key);
      const field = (fixture.nativeElement as HTMLElement)
        .querySelector("#rotation-config-edit_input_account-identity-edit")
        ?.closest("bit-form-field");
      expect(field?.querySelector("bit-hint")?.textContent?.trim()).toBe(key);
    });

    // The host driver rotates any existing account, root included; only ending sessions refuses
    // root and the connector's own login.
    it("doesn't tell admins that root or the connector's login can't be rotated on a host", () => {
      const hint = enMessage("pamRotationDetailUsernameHintHost");
      expect(hint).not.toContain("can't use");
      expect(hint).toContain("Sessions can't be ended for root");
      expect(hint).toContain("lock it out");
    });

    it("is the manual hint for a manual credential", async () => {
      const { component, fixture } = setup({
        configId: configId("cfg-1"),
        existingConfig: loadedConfig({ targetSystemMethod: "manual" }),
      });
      await fixture.whenStable();
      expect(component.usernameHintKey()).toBe("pamRotationDetailUsernameHintManual");
    });
  });

  describe("saving", () => {
    it("toasts and returns to the table without asking to discard", async () => {
      const { component, fixture, toastService } = setup({ configId: configId("cfg-1") });
      await fixture.whenStable();
      const nav = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
      component.settingsForm.controls.rotateOnAccessEnd.setValue(true);

      await component.submitEdit();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "pamRotationConfigSaved",
      });
      expect(nav).toHaveBeenCalledWith(rotationLink(ORG_ID, ROTATION_TABS.managedCredentials));
      expect(component.unsavedChanges()).toBe(false);
    });
  });

  describe("the footer", () => {
    it("holds Save and Cancel, in that order", async () => {
      const fixture = await renderPage();
      const row = actionButton(fixture, "save")!.parentElement!;
      expect(Array.from(row.querySelectorAll("button")).map((b) => b.id)).toEqual([
        "rotation-config-edit_button_save",
        "rotation-config-edit_button_cancel",
      ]);
    });
  });

  describe("the History tab", () => {
    it("drops the section heading and renders the history table", async () => {
      const fixture = await renderPage({
        tab: "history",
        existingConfig: { ...loadedConfig(), jobs: [rotationJob()] },
      });
      expect(fixture.nativeElement.querySelector("app-rotation-history")).not.toBeNull();
      expect(fixture.nativeElement.querySelector("h2")).toBeNull();
    });

    it("leaves a credential with no rotations to the history table's empty state", async () => {
      const fixture = await renderPage({ tab: "history" });
      expect(fixture.nativeElement.querySelector("app-rotation-history")).not.toBeNull();
      expect(fixture.nativeElement.querySelector("bit-card")).toBeNull();
    });
  });
});

describe("RotationConfigEditComponent: while a rotation job runs", () => {
  const TEN_MINUTES = 10 * 60_000;

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  async function settle(fixture: ComponentFixture<RotationConfigEditComponent>, ms = 0) {
    await jest.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
    await jest.advanceTimersByTimeAsync(0);
  }

  it("re-reads the config until the job ends, then unlocks editing", async () => {
    const { component, fixture, rotationSdk } = setup({
      configId: configId("cfg-1"),
      existingConfig: loadedConfig({ hasActiveJob: true }),
    });
    await settle(fixture);
    expect(rotationSdk.getConfig).toHaveBeenCalledTimes(1);
    expect(component.accountForm.controls.accountIdentity.disabled).toBe(true);

    rotationSdk.getConfig.mockResolvedValue(loadedConfig({ hasActiveJob: false }));
    await settle(fixture, 10_000);

    expect(rotationSdk.getConfig).toHaveBeenCalledTimes(2);
    expect(component.config().hasActiveJob).toBe(false);
    expect(component.accountForm.controls.accountIdentity.disabled).toBe(false);

    await settle(fixture, TEN_MINUTES);
    expect(rotationSdk.getConfig).toHaveBeenCalledTimes(2);
  });

  it("starts re-reading once Rotate now starts a job", async () => {
    const { component, fixture, rotationSdk } = setup({ configId: configId("cfg-1") });
    await settle(fixture);
    rotationSdk.getConfig
      .mockResolvedValueOnce(loadedConfig({ hasActiveJob: true }))
      .mockResolvedValue(loadedConfig({ hasActiveJob: false }));

    await component.rotateNow();
    expect(component.config().hasActiveJob).toBe(true);

    await settle(fixture, 10_000);
    expect(component.config().hasActiveJob).toBe(false);
  });

  it("does not re-read while no job runs", async () => {
    const { fixture, rotationSdk } = setup({ configId: configId("cfg-1") });
    await settle(fixture, TEN_MINUTES);

    expect(rotationSdk.getConfig).toHaveBeenCalledTimes(1);
  });

  it("stops re-reading after a failed read", async () => {
    const { fixture, rotationSdk } = setup({
      configId: configId("cfg-1"),
      existingConfig: loadedConfig({ hasActiveJob: true }),
    });
    await settle(fixture);
    rotationSdk.getConfig.mockRejectedValue(new Error("boom"));

    await settle(fixture, TEN_MINUTES);

    expect(rotationSdk.getConfig).toHaveBeenCalledTimes(2);
  });

  it("stops re-reading when the page is destroyed", async () => {
    const { fixture, rotationSdk } = setup({
      configId: configId("cfg-1"),
      existingConfig: loadedConfig({ hasActiveJob: true }),
    });
    await settle(fixture);

    fixture.destroy();
    await jest.advanceTimersByTimeAsync(TEN_MINUTES);

    expect(rotationSdk.getConfig).toHaveBeenCalledTimes(1);
  });
});

describe("RotationConfigEditComponent: breadcrumbs", () => {
  async function render(): Promise<HTMLElement> {
    const { fixture } = setup({ template: "real" });
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it("slots a bit-breadcrumbs straight into the header, with no wrapper or extra content", async () => {
    const el = await render();

    const slotted = el.querySelectorAll('bit-header [slot="breadcrumbs"]');
    expect(slotted).toHaveLength(1);
    expect(slotted[0].tagName).toBe("BIT-BREADCRUMBS");
  });

  it("leads back to the managed credentials list from the page title", async () => {
    const el = await render();

    const crumbs = Array.from(el.querySelectorAll("bit-breadcrumbs [bitOverflowItem]")).map(
      (crumb) => crumb.textContent?.trim(),
    );
    expect(crumbs).toEqual(["pamRotationTabManagedCredentials", "pamRotationConfigCreateTitle"]);
    expect(el.querySelector("bit-breadcrumbs bit-icon.bwi-managed-credential")).not.toBeNull();
  });
});

// Remove once #24875 lands: the label's look then belongs in form-control.component.spec.ts.
describe("RotationConfigEditComponent: checkbox look follows the control", () => {
  const manual = targetSystem({ id: sysId("sys-manual"), method: "manual", sealed: undefined });

  /** Whether the checkbox's `bit-form-control` draws its label as disabled. */
  function looksDisabled(fixture: ComponentFixture<RotationConfigEditComponent>, id: string) {
    fixture.detectChanges();
    const control = (fixture.nativeElement as HTMLElement)
      .querySelector(`#${id}`)!
      .closest("bit-form-control")!;
    return control.querySelector(".tw-text-fg-inactive") != null;
  }

  it("draws End active sessions as enabled once a target that supports it is picked", async () => {
    const { component, fixture } = setup({ template: "real", targetSystems: [targetSystem()] });
    await fixture.whenStable();
    const id = "rotation-config-edit_checkbox_terminate-sessions";
    expect(looksDisabled(fixture, id)).toBe(true);

    component.createForm.controls.targetSystemId.setValue(TARGET_SYSTEM_ID);

    expect(component.createForm.controls.terminateSessions.disabled).toBe(false);
    expect(looksDisabled(fixture, id)).toBe(false);
  });

  it("draws access-end rotation as disabled for a manual target, then enabled again", async () => {
    const { component, fixture } = setup({
      template: "real",
      targetSystems: [targetSystem(), manual],
    });
    await fixture.whenStable();
    const id = "rotation-config-edit_checkbox_rotate-on-access-end";

    component.createForm.controls.targetSystemId.setValue(String(manual.id));
    expect(looksDisabled(fixture, id)).toBe(true);

    component.createForm.controls.targetSystemId.setValue(TARGET_SYSTEM_ID);
    expect(looksDisabled(fixture, id)).toBe(false);
  });

  describe("on the edit page", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("draws End active sessions as enabled once a running job ends", async () => {
      const { component, fixture, rotationSdk } = setup({
        template: "real",
        configId: configId("cfg-1"),
        existingConfig: loadedConfig({ hasActiveJob: true }),
      });
      await jest.advanceTimersByTimeAsync(0);
      const id = "rotation-config-edit_checkbox_terminate-sessions-edit";
      expect(looksDisabled(fixture, id)).toBe(true);

      rotationSdk.getConfig.mockResolvedValue(loadedConfig({ hasActiveJob: false }));
      await jest.advanceTimersByTimeAsync(10_000);

      expect(component.accountForm.controls.terminateSessions.disabled).toBe(false);
      expect(looksDisabled(fixture, id)).toBe(false);
    });
  });
});
