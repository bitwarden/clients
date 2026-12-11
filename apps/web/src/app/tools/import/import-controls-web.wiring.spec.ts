import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute, convertToParamMap } from "@angular/router";
import { mock } from "jest-mock-extended";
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

import { ImportControlsWebComponent } from "./import-controls-web.component";
import { ImportRouteContext } from "./import-route-context";

/**
 * 1Password's API refuses requests from other sites, so the web vault cannot call it (the same rule
 * the flag-off flow has in `import.component.ts`). This pins what the real web host does with the
 * 1Password card: it goes to the file page and offers no direct import, as it does for every
 * direct importer.
 */
describe("ImportControlsWebComponent with 1Password", () => {
  let fixture: ComponentFixture<ImportControlsWebComponent>;

  const flush = () => new Promise((resolve) => setTimeout(resolve));
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    const platformUtils = mock<PlatformUtilsService>();
    platformUtils.getClientType.mockReturnValue(ClientType.Web);
    const policyService = mock<PolicyService>();
    policyService.policyAppliesToUser$.mockReturnValue(of(false));
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = new BehaviorSubject({ id: "user-1" as UserId } as Account);
    const destinationService = Object.assign(mock<ImportDestinationServiceAbstraction>(), {
      destinations$: of({ options: [], hasStep: false }),
    });

    await TestBed.configureTestingModule({
      imports: [ImportControlsWebComponent],
      providers: [
        { provide: ImportStagingServiceAbstraction, useValue: new DefaultImportStagingService() },
        { provide: ImportDestinationServiceAbstraction, useValue: destinationService },
        { provide: ImportRouteContext, useValue: mock<ImportRouteContext>() },
        { provide: ImportOutcomePresenter, useValue: mock<ImportOutcomePresenter>() },
        { provide: PlatformUtilsService, useValue: platformUtils },
        { provide: PolicyService, useValue: policyService },
        { provide: AccountService, useValue: accountService },
        { provide: SdkService, useValue: mock<SdkService>() },
        { provide: SyncService, useValue: mock<SyncService>() },
        {
          provide: RestrictedItemTypesService,
          useValue: Object.assign(mock<RestrictedItemTypesService>(), { restricted$: of([]) }),
        },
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

    fixture = TestBed.createComponent(ImportControlsWebComponent);
    fixture.detectChanges();
    for (let i = 0; i < 4; i++) {
      await flush();
      fixture.detectChanges();
    }
  });

  it("opens the file page and offers no direct import", () => {
    expect(el().querySelector("importer-controls-manual")).not.toBeNull();
    expect(el().querySelector("importer-controls-direct")).toBeNull();
    expect(el().querySelector("#importer-controls_button_directly-import-instead")).toBeNull();
    expect(el().querySelector("#importer-controls_input_onepassword-email")).toBeNull();
  });
});
