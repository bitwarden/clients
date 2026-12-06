import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute, convertToParamMap, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { AbstractThemingService } from "@bitwarden/angular/platform/services/theming/theming.service.abstraction";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ClientType } from "@bitwarden/common/enums";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { ThemeTypes } from "@bitwarden/common/platform/enums";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { DialogService, ToastService } from "@bitwarden/components";
import {
  DefaultImportStagingService,
  ImportDestinationServiceAbstraction,
  ImportStagingServiceAbstraction,
} from "@bitwarden/importer-core";
import { ImportOutcomePresenter } from "@bitwarden/importer-ui";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, KeyGenerationService } from "@bitwarden/legacy-crypto";
import { StateProvider } from "@bitwarden/state";

import { ImportControlsDesktopComponent } from "./import-controls-desktop.component";

// jsdom does not expose Symbol.dispose, but TypeScript's output for `using ref = sdk.take()` needs it.
if (!Symbol.dispose) {
  Object.defineProperty(Symbol, "dispose", { value: Symbol("Symbol.dispose") });
}

// The desktop SSO window talks to the main process through this preload global, which Angular's
// teardown reaches when it destroys the component, after this file's own hooks have run.
(globalThis as any).ipc = {
  tools: { onePasswordSso: { login: jest.fn(), cancel: jest.fn().mockResolvedValue(undefined) } },
};

const SECRET_KEY = "A3-AAAAAA-AAAAAAAAAAAAAAAAAAAAAAAAAA";

/**
 * Mounts the real desktop host with its real providers, the real controls component and the real
 * import service, and drives the 1Password flow through the DOM. Only leaf services and the SDK are
 * mocked, so a provider that is missing or scoped wrongly fails here, not in the running app.
 */
describe("ImportControlsDesktopComponent wired to the real import flow", () => {
  let fixture: ComponentFixture<ImportControlsDesktopComponent>;
  let router: MockProxy<Router>;
  let stagingService: DefaultImportStagingService;
  let presenter: MockProxy<ImportOutcomePresenter>;
  let syncService: MockProxy<SyncService>;
  let importers: {
    onepassword_sign_in_methods: jest.Mock;
    open_onepassword_account: jest.Mock;
    open_onepassword_account_sso: jest.Mock;
    submit_onepassword_account: jest.Mock;
  };
  const handle = {
    skipped_vaults: (): never[] => [],
    skipped_items: (): never[] => [],
    item_counts: (): never[] => [],
    free: jest.fn(),
  };
  let hasStep: boolean;

  const flush = () => new Promise((resolve) => setTimeout(resolve));
  const el = () => fixture.nativeElement as HTMLElement;
  const byId = (id: string) => el().querySelector<HTMLInputElement>(`#${id}`);
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await flush();
      fixture.detectChanges();
    }
  };
  const type = (id: string, value: string) => {
    const input = byId(id)!;
    input.value = value;
    input.dispatchEvent(new Event("input"));
    fixture.detectChanges();
  };
  const pressContinue = async () => {
    byId("importer-controls_button_continue")!.click();
    await settle();
  };
  const enterAccount = async () => {
    await pressContinue();
    type("importer-controls_input_onepassword-email", "user@example.com");
    type("importer-controls_input_onepassword-sign-in-address", "acme");
  };

  const summary = {
    imported: { ciphers: [{ type: 1, count: 2 }], folders: 1, collections: 0 },
    skipped_vaults: [] as string[],
    skipped_items: [] as string[],
  };

  const setup = async () => {
    router = mock<Router>();
    router.navigate.mockResolvedValue(true);
    stagingService = new DefaultImportStagingService();
    presenter = mock<ImportOutcomePresenter>();
    syncService = mock<SyncService>();
    syncService.fullSync.mockResolvedValue(true);

    importers = {
      onepassword_sign_in_methods: jest.fn().mockResolvedValue({ password: true, sso: false }),
      open_onepassword_account: jest.fn().mockResolvedValue(handle),
      open_onepassword_account_sso: jest.fn().mockResolvedValue(handle),
      submit_onepassword_account: jest.fn().mockResolvedValue(summary.imported),
    };
    const sdkService = mock<SdkService>();
    sdkService.userClient$.mockReturnValue(
      of({
        take: () => ({
          value: { importers: () => importers },
          [Symbol.dispose]: (): void => undefined,
        }),
      }) as any,
    );

    const platformUtils = mock<PlatformUtilsService>();
    platformUtils.getClientType.mockReturnValue(ClientType.Desktop);
    const policyService = mock<PolicyService>();
    policyService.policyAppliesToUser$.mockReturnValue(of(false));
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = new BehaviorSubject({ id: "user-1" as UserId } as Account);
    const restricted = Object.assign(mock<RestrictedItemTypesService>(), { restricted$: of([]) });
    const destinationService = Object.assign(mock<ImportDestinationServiceAbstraction>(), {
      destinations$: of(
        hasStep
          ? {
              options: [
                {
                  id: "myVault",
                  kind: "myVault",
                  sharedFolders: [],
                  restrictions: [],
                  removedTypes: [],
                },
              ],
              hasStep: true,
            }
          : { options: [], hasStep: false },
      ),
    });

    await TestBed.configureTestingModule({
      imports: [ImportControlsDesktopComponent],
      providers: [
        { provide: Router, useValue: router },
        { provide: ImportStagingServiceAbstraction, useValue: stagingService },
        { provide: ImportDestinationServiceAbstraction, useValue: destinationService },
        { provide: ImportOutcomePresenter, useValue: presenter },
        { provide: PlatformUtilsService, useValue: platformUtils },
        { provide: PolicyService, useValue: policyService },
        { provide: AccountService, useValue: accountService },
        { provide: SdkService, useValue: sdkService },
        { provide: SyncService, useValue: syncService },
        { provide: RestrictedItemTypesService, useValue: restricted },
        {
          provide: I18nService,
          useValue: mock<I18nService>({
            t: (key: string, ...p: unknown[]) => (p.length ? `${key}:${p.join(",")}` : key),
          }),
        },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: ConfigService, useValue: mock<ConfigService>() },
        { provide: ApiService, useValue: mock<ApiService>() },
        { provide: CipherService, useValue: mock<CipherService>() },
        { provide: FolderService, useValue: mock<FolderService>() },
        { provide: CollectionService, useValue: mock<CollectionService>() },
        { provide: KeyService, useValue: mock<KeyService>() },
        { provide: EncryptService, useValue: mock<EncryptService>() },
        { provide: KeyGenerationService, useValue: mock<KeyGenerationService>() },
        { provide: StateProvider, useValue: mock<StateProvider>() },
        {
          provide: AbstractThemingService,
          useValue: { theme$: of(ThemeTypes.Light) } as Partial<AbstractThemingService>,
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ importType: "1password" }),
              queryParamMap: convertToParamMap({}),
            },
            paramMap: of(convertToParamMap({ importType: "1password" })),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ImportControlsDesktopComponent);
    fixture.detectChanges();
    await settle();
  };

  beforeEach(() => {
    hasStep = false;
  });

  it("opens 1Password on the direct intro, not the file page", async () => {
    await setup();

    expect(el().querySelector("importer-controls-direct")).not.toBeNull();
    expect(el().querySelector("importer-controls-manual")).toBeNull();
    expect(el().textContent).toContain("importDataDirectTitle");
    expect(el().textContent).toContain("importDataAutomaticTransferBody");
  });

  it("goes from the intro to the account details", async () => {
    await setup();

    await pressContinue();

    expect(byId("importer-controls_input_onepassword-email")).not.toBeNull();
    expect(byId("importer-controls_input_onepassword-sign-in-address")).not.toBeNull();
    expect(byId("importer-controls_select_onepassword-domain")).not.toBeNull();
  });

  it("imports through the real service and SDK when there is no location step, then continues", async () => {
    await setup();
    await enterAccount();

    await pressContinue();

    expect(importers.onepassword_sign_in_methods).toHaveBeenCalledWith("user@example.com", {
      subdomain: "acme",
      domain: "Global",
    });
    expect(byId("importer-controls_input_onepassword-secret-key")).not.toBeNull();

    type("importer-controls_input_onepassword-secret-key", SECRET_KEY);
    type("importer-controls_input_onepassword-password", "pw");
    await pressContinue();

    expect(importers.open_onepassword_account).toHaveBeenCalledTimes(1);
    const [credentials] = importers.open_onepassword_account.mock.calls[0];
    expect(credentials).toEqual({
      username: "user@example.com",
      password: "pw",
      account_key: SECRET_KEY,
      sign_in_address: { subdomain: "acme", domain: "Global" },
    });
    expect(importers.submit_onepassword_account).toHaveBeenCalledTimes(1);
    const [submitted, options] = importers.submit_onepassword_account.mock.calls[0];
    expect(submitted).toBe(handle);
    expect(options.organization_id).toBeUndefined();
    expect(syncService.fullSync).toHaveBeenCalled();
    expect(presenter.present).toHaveBeenCalledWith(
      { kind: "importedWithSdk", sdkSummary: summary.imported },
      expect.anything(),
    );
    expect(router.navigate).toHaveBeenCalled();
  });

  it("stages the account instead of importing when there is a location step, and goes to it", async () => {
    hasStep = true;
    await setup();
    await enterAccount();
    await pressContinue();
    type("importer-controls_input_onepassword-secret-key", SECRET_KEY);
    type("importer-controls_input_onepassword-password", "pw");

    await pressContinue();

    expect(importers.open_onepassword_account).toHaveBeenCalledTimes(1);
    expect(importers.submit_onepassword_account).not.toHaveBeenCalled();
    expect(stagingService.current()).toEqual({
      kind: "onepassword",
      account: { email: "user@example.com", subdomain: "acme", domain: "Global" },
      opened: expect.anything(),
    });
    expect(router.navigate).toHaveBeenCalled();
  });

  it("takes a single sign-on account through the SDK's single sign-on import, because the host provides its sign-in window", async () => {
    await setup();
    importers.onepassword_sign_in_methods.mockResolvedValue({ password: false, sso: true });
    await enterAccount();

    await pressContinue();

    // Without the host's provider the default says single sign-on is unsupported and the user is
    // told so; with it, no Secret Key is asked for and the SSO import runs.
    expect(byId("importer-controls_input_onepassword-secret-key")).toBeNull();
    expect(importers.open_onepassword_account_sso).toHaveBeenCalledTimes(1);
    expect(importers.open_onepassword_account).not.toHaveBeenCalled();
  });
});
