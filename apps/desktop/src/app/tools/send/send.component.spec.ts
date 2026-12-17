// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { ChangeDetectionStrategy, ChangeDetectorRef, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { ActivatedRoute } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { SendDecryptionService } from "@bitwarden/common/tools/send/services/send-decryption.service";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { SearchService } from "@bitwarden/common/vault/abstractions/search.service";
import { DialogService, ToastService } from "@bitwarden/components";
import {
  SendItemsService,
  SendListFiltersService,
  DefaultSendFormConfigService,
  SendAddEditDialogComponent,
  SendFormConfig,
  SendFormService,
  SendItemDialogResult,
  SendSuccessDrawerComponent,
} from "@bitwarden/send-ui";

import { DesktopHeaderComponent } from "../../layout/header";

import { SendComponent } from "./send.component";

@Component({
  selector: "app-header",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockDesktopHeaderComponent {}

describe("SendComponent", () => {
  let component: SendComponent;
  let fixture: ComponentFixture<SendComponent>;
  let sendService: MockProxy<SendService>;
  let accountService: MockProxy<AccountService>;
  let policyService: MockProxy<PolicyService>;
  let sendItemsService: MockProxy<SendItemsService>;
  let sendListFiltersService: MockProxy<SendListFiltersService>;
  let changeDetectorRef: MockProxy<ChangeDetectorRef>;
  let sendFormConfigService: MockProxy<DefaultSendFormConfigService>;
  let dialogService: MockProxy<DialogService>;
  let environmentService: MockProxy<EnvironmentService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let sendApiService: MockProxy<SendApiService>;
  let toastService: MockProxy<ToastService>;
  let i18nService: MockProxy<I18nService>;
  let configService: MockProxy<ConfigService>;
  let sendFormService: MockProxy<SendFormService>;
  let sendDecryptionService: MockProxy<SendDecryptionService>;

  beforeEach(async () => {
    sendService = mock<SendService>();
    accountService = mock<AccountService>();
    policyService = mock<PolicyService>();
    changeDetectorRef = mock<ChangeDetectorRef>();
    sendFormConfigService = mock<DefaultSendFormConfigService>();
    dialogService = mock<DialogService>();
    environmentService = mock<EnvironmentService>();
    platformUtilsService = mock<PlatformUtilsService>();
    sendApiService = mock<SendApiService>();
    toastService = mock<ToastService>();
    i18nService = mock<I18nService>();
    configService = mock<ConfigService>();
    sendFormService = mock<SendFormService>();
    sendDecryptionService = mock<SendDecryptionService>();

    configService.getFeatureFlag$.mockReturnValue(of(false));
    configService.getFeatureFlag.mockResolvedValue(false);

    // Setup environmentService mock
    environmentService.getEnvironment.mockResolvedValue({
      getSendUrl: () => "https://send.bitwarden.com/#/",
    } as any);

    // Setup i18nService mock
    i18nService.t.mockImplementation((key: string) => key);

    // Mock SendItemsService with all required observables
    sendItemsService = mock<SendItemsService>();
    sendItemsService.filteredAndSortedSends$ = of([]);
    sendItemsService.loading$ = of(false);
    sendItemsService.emptyList$ = of(false);
    sendItemsService.noFilteredResults$ = of(false);
    sendItemsService.latestSearchText$ = of("");

    // Mock SendListFiltersService
    sendListFiltersService = mock<SendListFiltersService>();

    // Mock sendViews$ observable
    sendService.sendViews$ = of([]);

    // Mock activeAccount$ observable
    // These streams must not complete: SendPolicyService caches completed streams for good, which
    // would stop later tests from changing the policies.
    accountService.activeAccount$ = new BehaviorSubject({ id: "test-user-id" } as any);
    policyService.policyAppliesToUser$ = jest.fn().mockReturnValue(new BehaviorSubject(false));
    policyService.policiesByType$ = jest.fn().mockReturnValue(new BehaviorSubject([]));

    // Mock SearchService methods needed by base component
    const mockSearchService = mock<SearchService>();
    mockSearchService.isSearchable.mockResolvedValue(false);

    await TestBed.configureTestingModule({
      imports: [SendComponent],
      providers: [
        provideNoopAnimations(),
        { provide: SendService, useValue: sendService },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: EnvironmentService, useValue: environmentService },
        { provide: SearchService, useValue: mockSearchService },
        { provide: PolicyService, useValue: policyService },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: SendApiService, useValue: sendApiService },
        { provide: DialogService, useValue: dialogService },
        { provide: DefaultSendFormConfigService, useValue: sendFormConfigService },
        { provide: ToastService, useValue: toastService },
        { provide: AccountService, useValue: accountService },
        { provide: SendItemsService, useValue: sendItemsService },
        { provide: SendListFiltersService, useValue: sendListFiltersService },
        { provide: ChangeDetectorRef, useValue: changeDetectorRef },
        {
          provide: BillingAccountProfileStateService,
          useValue: mock<BillingAccountProfileStateService>(),
        },
        { provide: MessagingService, useValue: mock<MessagingService>() },
        { provide: ConfigService, useValue: configService },
        { provide: OrganizationService, useValue: mock<OrganizationService>() },
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({}),
          },
        },
        {
          provide: SendFormService,
          useValue: sendFormService,
        },
        {
          provide: SendDecryptionService,
          useValue: sendDecryptionService,
        },
      ],
    })
      .overrideComponent(SendComponent, {
        remove: { imports: [DesktopHeaderComponent] },
        add: {
          imports: [MockDesktopHeaderComponent],
          providers: [
            { provide: DefaultSendFormConfigService, useValue: sendFormConfigService },
            { provide: PremiumUpgradePromptService, useValue: mock<PremiumUpgradePromptService>() },
          ],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(SendComponent);
    component = fixture.componentInstance;
  });

  it("creates component", () => {
    expect(component).toBeTruthy();
  });

  describe("addSend", () => {
    beforeEach(() => {
      jest.clearAllMocks();
    });

    it("opens dialog with correct config for Text send", async () => {
      const mockConfig = { mode: "add", sendType: SendType.Text } as SendFormConfig;
      const mockDialogRef = { closed: of(true) };

      sendFormConfigService.buildConfig.mockResolvedValue(mockConfig);
      const openDrawerSpy = jest
        .spyOn(SendAddEditDialogComponent, "openDrawer")
        .mockReturnValue(mockDialogRef as any);

      await component["addSend"](SendType.Text);

      expect(sendFormConfigService.buildConfig).toHaveBeenCalledWith(
        "add",
        undefined,
        SendType.Text,
      );
      expect(openDrawerSpy).toHaveBeenCalled();
      expect(openDrawerSpy.mock.calls[0][1]).toEqual({
        formConfig: mockConfig,
        closePredicate: expect.any(Function),
      });
    });

    it("opens dialog with correct config for File send", async () => {
      const mockConfig = { mode: "add", sendType: SendType.File } as SendFormConfig;
      const mockDialogRef = { closed: of(true) };

      sendFormConfigService.buildConfig.mockResolvedValue(mockConfig);
      const openDrawerSpy = jest
        .spyOn(SendAddEditDialogComponent, "openDrawer")
        .mockReturnValue(mockDialogRef as any);

      await component["addSend"](SendType.File);

      expect(sendFormConfigService.buildConfig).toHaveBeenCalledWith(
        "add",
        undefined,
        SendType.File,
      );
      expect(openDrawerSpy).toHaveBeenCalled();
      expect(openDrawerSpy.mock.calls[0][1]).toEqual({
        formConfig: mockConfig,
        closePredicate: expect.any(Function),
      });
    });
  });

  describe("success drawer", () => {
    beforeEach(() => {
      jest.clearAllMocks();
    });

    it("opens the success drawer with the created Send", async () => {
      const createdSend = new SendView();
      createdSend.id = "created-send-id";
      const mockConfig = { mode: "add", sendType: SendType.Text } as SendFormConfig;
      const mockDialogRef = {
        closed: of({ result: SendItemDialogResult.Created, send: createdSend }),
      };

      sendFormConfigService.buildConfig.mockResolvedValue(mockConfig);
      jest.spyOn(SendAddEditDialogComponent, "openDrawer").mockReturnValue(mockDialogRef as any);
      // The component resolves its own DialogService instance (see the onRemoveAuth tests).
      const openDrawerSpy = jest
        .spyOn(component["dialogService"], "openDrawer")
        .mockResolvedValue(undefined);

      await component["addSend"](SendType.Text);

      expect(openDrawerSpy).toHaveBeenCalledWith(SendSuccessDrawerComponent, {
        data: { send: createdSend },
      });
    });
  });

  describe("selectSend", () => {
    beforeEach(() => {
      jest.clearAllMocks();
    });

    it("opens dialog with correct config for editing send", async () => {
      const mockConfig = { mode: "edit", sendId: "test-send-id" } as SendFormConfig;
      const mockDialogRef = { closed: of(true) };

      sendFormConfigService.buildConfig.mockResolvedValue(mockConfig);
      const openDrawerSpy = jest
        .spyOn(SendAddEditDialogComponent, "openDrawer")
        .mockReturnValue(mockDialogRef as any);

      await component["selectSend"]("test-send-id");

      expect(sendFormConfigService.buildConfig).toHaveBeenCalledWith("edit", "test-send-id");
      expect(openDrawerSpy).toHaveBeenCalled();
      expect(openDrawerSpy.mock.calls[0][1]).toEqual({
        formConfig: mockConfig,
        closePredicate: expect.any(Function),
      });
    });
  });

  describe("onEditSend", () => {
    it("selects the send for editing", async () => {
      jest.spyOn(component as any, "selectSend").mockResolvedValue(undefined);
      const mockSend = new SendView();
      mockSend.id = "edit-send-id";

      await component["onEditSend"](mockSend);

      expect(component["selectSend"]).toHaveBeenCalledWith("edit-send-id");
    });
  });

  describe("onCopySend", () => {
    it("copies send link to clipboard and shows success toast", async () => {
      const mockSend = {
        accessId: "test-access-id",
        urlB64Key: "test-key",
      } as SendView;

      await component["onCopySend"](mockSend);

      expect(environmentService.getEnvironment).toHaveBeenCalled();
      expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(
        "https://send.bitwarden.com/#/test-access-id/test-key",
      );
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: expect.any(String),
      });
    });

    it("does not copy the link for a Send that doesn't comply with policy", async () => {
      const mockSend = {
        accessId: "test-access-id",
        urlB64Key: "test-key",
        disabled: true,
      } as SendView;

      await component["onCopySend"](mockSend);

      expect(platformUtilsService.copyToClipboard).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
    });
  });

  describe("empty state create dropdown", () => {
    const emptyStateDropdown = "tools-new-send-dropdown-v2[slot='empty-button']";

    // The component reads its observables when constructed, so each test sets up the policies and
    // list state first and then creates a fresh fixture.
    function renderEmptyState(allowedSendTypesByOrg: SendType[][]) {
      sendItemsService.emptyList$ = of(true);
      policyService.policiesByType$ = jest
        .fn()
        .mockReturnValue(
          new BehaviorSubject(
            allowedSendTypesByOrg.map((allowedSendTypes) => ({ data: { allowedSendTypes } })),
          ),
        );

      // SendPolicyService shares its policy streams while subscribed, so the fixture from the outer
      // beforeEach must be destroyed for the new policies to be picked up.
      fixture.destroy();
      fixture = TestBed.createComponent(SendComponent);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it("shows the create dropdown when the user can create Sends", () => {
      const element = renderEmptyState([[SendType.Text, SendType.File]]);

      expect(element.querySelector(emptyStateDropdown)).not.toBeNull();
    });

    it("hides the create dropdown when the user's orgs allow no Send types in common", () => {
      const element = renderEmptyState([[SendType.Text], [SendType.File]]);

      expect(element.querySelector(emptyStateDropdown)).toBeNull();
    });

    it("hides the create dropdown when the legacy Disable Send policy applies", () => {
      policyService.policyAppliesToUser$ = jest.fn().mockReturnValue(new BehaviorSubject(true));

      const element = renderEmptyState([]);

      expect(element.querySelector(emptyStateDropdown)).toBeNull();
    });
  });

  describe("onRemoveAuth", () => {
    // The component resolves its own DialogService instance (provided by an imported module), so
    // stub the instance it actually uses rather than the root-level mock.
    let openSimpleDialog: jest.SpyInstance;

    beforeEach(() => {
      openSimpleDialog = jest.spyOn(component["dialogService"], "openSimpleDialog");
    });

    it("uses email verification text for email-verified Sends", async () => {
      openSimpleDialog.mockResolvedValue(true);
      const mockSend = { id: "send-id", authType: AuthType.Email } as SendView;

      await component["onRemoveAuth"](mockSend);

      expect(openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({
          title: { key: "removeEmailVerification" },
          content: { key: "removeSendEmailVerificationConfirmation" },
        }),
      );
      expect(sendApiService.removeAuth).toHaveBeenCalledWith("send-id");
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "removedEmailVerification" }),
      );
    });

    it("uses password text for password-protected Sends", async () => {
      openSimpleDialog.mockResolvedValue(true);
      const mockSend = { id: "send-id", authType: AuthType.Password } as SendView;

      await component["onRemoveAuth"](mockSend);

      expect(openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({
          title: { key: "removePassword" },
          content: { key: "removeSendPasswordConfirmation" },
        }),
      );
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "removedPassword" }),
      );
    });

    it("does not remove authentication when the user cancels", async () => {
      openSimpleDialog.mockResolvedValue(false);
      const mockSend = { id: "send-id", authType: AuthType.Email } as SendView;

      await component["onRemoveAuth"](mockSend);

      expect(sendApiService.removeAuth).not.toHaveBeenCalled();
    });
  });
});
