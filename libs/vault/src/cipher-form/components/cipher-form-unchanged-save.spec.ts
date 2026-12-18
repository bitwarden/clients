import { signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute } from "@angular/router";
import { mock } from "jest-mock-extended";
import { EMPTY, of } from "rxjs";

import { ViewCacheService } from "@bitwarden/angular/platform/view-cache";
import { NudgesService } from "@bitwarden/angular/vault";
import { AuditService } from "@bitwarden/common/abstractions/audit.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { EventCollectionService } from "@bitwarden/common/dirt/event-logs";
import { ClientType, DeviceType } from "@bitwarden/common/enums";
import { UriMatchStrategy } from "@bitwarden/common/models/domain/domain-service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { CipherId, CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { comparableEditRequest } from "@bitwarden/common/vault/utils/comparable-edit-request";
import { ToastService } from "@bitwarden/components";

import { PasswordRepromptService } from "../../services/password-reprompt.service";
import { SshImportPromptService } from "../../services/ssh-import-prompt.service";
import { CipherFormConfig } from "../abstractions/cipher-form-config.service";
import { CipherFormGenerationService } from "../abstractions/cipher-form-generation.service";
import { CipherFormService } from "../abstractions/cipher-form.service";
import { TotpCaptureService } from "../abstractions/totp-capture.service";
import { CipherFormContainer } from "../cipher-form-container";
import { CipherFormCacheService } from "../services/default-cipher-form-cache.service";

import { CipherFormComponent } from "./cipher-form.component";

const userId = "c2d4e6f8-1a3b-4c5d-8e7f-9a0b1c2d3e4f" as UserId;
const cipherId = "5f8e2c1a-3b4d-4e6f-9a7b-1c2d3e4f5a6b" as CipherId;
const organizationId = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d" as OrganizationId;
const collectionId = "9c8b7a6f-5e4d-4c3b-8a2f-1e0d9c8b7a6f" as CollectionId;

/**
 * An org item as a user with edit access opens it, with each optional value left unset: the shape
 * an item has when it was created without those sections being touched.
 */
const sparseCipher = (type: CipherType): CipherView => {
  const view = new CipherView();
  view.id = cipherId;
  view.organizationId = organizationId;
  view.collectionIds = [collectionId];
  view.type = type;
  view.name = "Item";
  view.edit = true;
  view.viewPassword = true;
  if (type === CipherType.Login) {
    view.login = new LoginView();
    view.login.username = "user";
    view.login.password = "password";
    const uri = new LoginUriView();
    uri.uri = "https://example.com";
    view.login.uris = [uri];
  }
  if (type === CipherType.SshKey) {
    // An SSH key item always has its key material.
    view.sshKey.privateKey = "private-key";
    view.sshKey.publicKey = "public-key";
    view.sshKey.keyFingerprint = "fingerprint";
  }
  return view;
};

describe("CipherFormComponent saved without changes", () => {
  let fixture: ComponentFixture<CipherFormComponent>;
  let saveCipher: jest.Mock;

  const render = async (type: CipherType) => {
    const cipherFormService = mock<CipherFormService>();
    cipherFormService.decryptCipher.mockImplementation(async () => sparseCipher(type));
    saveCipher = cipherFormService.saveCipher.mockImplementation(async (view) => view);

    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: userId, email: "user@example.com" } as Account);

    const cipherArchiveService = mock<CipherArchiveService>();
    cipherArchiveService.userCanArchive$.mockReturnValue(of(true));

    const autofillSettingsService = mock<AutofillSettingsServiceAbstraction>();
    autofillSettingsService.autofillOnPageLoad$ = of(false);
    autofillSettingsService.autofillOnPageLoadDefault$ = of(false);
    autofillSettingsService.httpAuthenticationAvailable$ = of(true);

    const domainSettingsService = mock<DomainSettingsService>();
    domainSettingsService.resolvedDefaultUriMatchStrategy$ = of(UriMatchStrategy.Domain);

    const platformUtilsService = mock<PlatformUtilsService>();
    platformUtilsService.getClientType.mockReturnValue(ClientType.Browser);
    platformUtilsService.getDevice.mockReturnValue(DeviceType.ChromeExtension);
    platformUtilsService.isSafari.mockReturnValue(false);

    const passwordRepromptService = mock<PasswordRepromptService>();
    passwordRepromptService.enabled$ = of(true);

    const policyService = mock<PolicyService>();
    policyService.policiesByType$.mockReturnValue(of([]));

    const nudgesService = mock<NudgesService>();
    nudgesService.showNudgeSpotlight$.mockReturnValue(of(false));

    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(false) as any);
    configService.getFeatureFlag.mockResolvedValue(false as any);

    const avatarService = mock<AvatarService>();
    avatarService.getUserAvatarColor$.mockReturnValue(of(null));

    const organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(of([]));

    const cipherAuthorizationService = mock<CipherAuthorizationService>();
    cipherAuthorizationService.canDeleteCipher$.mockReturnValue(of(false));

    const sdkService = mock<SdkService>();
    sdkService.client$ = EMPTY;

    const organization = { id: organizationId, name: "Org", enabled: true } as Organization;
    const config: CipherFormConfig = {
      mode: "edit",
      cipherType: type,
      admin: false,
      organizationDataOwnershipDisabled: true,
      organizations: [organization],
      collections: [
        Object.assign(new CollectionView({ id: collectionId, organizationId, name: "Col" }), {
          assigned: true,
          readOnly: false,
        }),
      ],
      folders: [Object.assign(new FolderView(), { id: undefined, name: "No folder" })],
      originalCipher: Object.assign(new Cipher(), {
        id: cipherId,
        organizationId,
        collectionIds: [collectionId],
        type,
        edit: true,
        viewPassword: true,
      }),
    };

    await TestBed.configureTestingModule({
      imports: [CipherFormComponent],
      providers: [
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: CipherFormService, useValue: cipherFormService },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: AccountService, useValue: accountService },
        {
          provide: BillingAccountProfileStateService,
          useValue: mock<BillingAccountProfileStateService>(),
        },
        { provide: CipherArchiveService, useValue: cipherArchiveService },
        { provide: AutofillSettingsServiceAbstraction, useValue: autofillSettingsService },
        { provide: DomainSettingsService, useValue: domainSettingsService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: PasswordRepromptService, useValue: passwordRepromptService },
        { provide: PolicyService, useValue: policyService },
        { provide: NudgesService, useValue: nudgesService },
        { provide: ConfigService, useValue: configService },
        { provide: AvatarService, useValue: avatarService },
        { provide: OrganizationService, useValue: organizationService },
        { provide: CipherAuthorizationService, useValue: cipherAuthorizationService },
        { provide: SdkService, useValue: sdkService },
        { provide: CipherService, useValue: mock<CipherService>() },
        { provide: EventCollectionService, useValue: mock<EventCollectionService>() },
        { provide: AuditService, useValue: mock<AuditService>() },
        { provide: CipherFormGenerationService, useValue: mock<CipherFormGenerationService>() },
        { provide: TotpCaptureService, useValue: mock<TotpCaptureService>() },
        { provide: SshImportPromptService, useValue: mock<SshImportPromptService>() },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParams: {} } } },
        {
          provide: ViewCacheService,
          useValue: { signal: () => Object.assign(signal(null), { set: jest.fn() }) },
        },
      ],
    })
      .overrideComponent(CipherFormComponent, {
        set: {
          providers: [
            { provide: CipherFormContainer, useExisting: CipherFormComponent },
            {
              provide: CipherFormCacheService,
              useValue: {
                getCachedCipherView: (): null => null,
                cacheCipherView: jest.fn(),
                clearCache: jest.fn(),
                initializedWithValue: false,
              },
            },
          ],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(CipherFormComponent);
    fixture.componentRef.setInput("config", config);
    fixture.componentRef.setInput("formId", "cipher-form");
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  };

  it.each(Object.entries(CipherType))(
    "saves an org %s with unset optional values unchanged",
    async (_, type) => {
      await render(type);

      await fixture.componentInstance.submit();

      expect(saveCipher).toHaveBeenCalledTimes(1);
      const saved: CipherView = saveCipher.mock.calls[0][0];
      expect(comparableEditRequest(saved)).toEqual(comparableEditRequest(sparseCipher(type)));
    },
  );
});
