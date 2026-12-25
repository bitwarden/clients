import { mock, MockProxy, mockReset } from "jest-mock-extended";
import { BehaviorSubject, of, Subject } from "rxjs";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { UserVerificationService } from "@bitwarden/common/auth/services/user-verification/user-verification.service";
import {
  AutofillOverlayVisibility,
  AutofillTargetingRuleTypes,
  FormPurposeCategories,
} from "@bitwarden/common/autofill/constants";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import {
  DefaultDomainSettingsService,
  DomainSettingsService,
} from "@bitwarden/common/autofill/services/domain-settings.service";
import { UserNotificationSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/user-notification-settings.service";
import { InlineMenuVisibilitySetting } from "@bitwarden/common/autofill/types";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { EventType } from "@bitwarden/common/dirt/event-logs";
import { EventCollectionService } from "@bitwarden/common/dirt/event-logs/services/event-collection.service";
import { FeatureFlagValueType } from "@bitwarden/common/enums/feature-flag.enum";
import {
  UriMatchStrategy,
  UriMatchStrategySetting,
} from "@bitwarden/common/models/domain/domain-service";
import { AnimationControlService } from "@bitwarden/common/platform/abstractions/animation-control.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { MessageListener } from "@bitwarden/common/platform/messaging";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import {
  FakeStateProvider,
  FakeAccountService,
  mockAccountServiceWith,
  subscribeTo,
} from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FieldType, LinkedIdType, LoginLinkedId, CipherType } from "@bitwarden/common/vault/enums";
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { IdentityView } from "@bitwarden/common/vault/models/view/identity.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { SshKeyView } from "@bitwarden/common/vault/models/view/ssh-key.view";
import { TotpService } from "@bitwarden/common/vault/services/totp.service";

import { BrowserApi } from "../../platform/browser/browser-api";
import { BrowserScriptInjectorService } from "../../platform/services/browser-script-injector.service";
import { stampWebExtSender } from "../../platform/utils/web-ext-sender";
import { AutofillMessageCommand, AutofillMessageSender } from "../enums/autofill-message.enums";
import { AutofillOutcome } from "../enums/autofill-outcome.enum";
import { InlineMenuFillTypes } from "../enums/autofill-overlay.enum";
import AutofillField from "../models/autofill-field";
import AutofillPageDetails from "../models/autofill-page-details";
import AutofillScript from "../models/autofill-script";
import {
  createAutofillFieldMock,
  createAutofillFormMock,
  createAutofillPageDetailsMock,
  createAutofillScriptMock,
  createChromeTabMock,
  createGenerateFillScriptOptionsMock,
} from "../spec/autofill-mocks";
import { flushPromises } from "../spec/testing-utils";
import * as qualification from "../utils/qualification";

import { AutofillLifecycleService } from "./abstractions/autofill-lifecycle.service";
import {
  AutoFillOptions,
  CollectPageDetailsResponseMessage,
  GenerateFillScriptOptions,
} from "./abstractions/autofill.service";
import { AutoFillConstants } from "./autofill-constants";
import AutofillService from "./autofill.service";

const mockEquivalentDomains = [
  ["example.com", "exampleapp.com", "example.co.uk", "ejemplo.es"],
  ["bitwarden.com", "bitwarden.co.uk", "sm-bitwarden.com"],
  ["example.co.uk", "exampleapp.co.uk"],
];

describe("AutofillService", () => {
  let autofillService: AutofillService;
  const cipherService = mock<CipherService>();
  let inlineMenuVisibilityMock$!: BehaviorSubject<InlineMenuVisibilitySetting>;
  let showInlineMenuCardsMock$!: BehaviorSubject<boolean>;
  let showInlineMenuIdentitiesMock$!: BehaviorSubject<boolean>;
  let autofillSettingsService: MockProxy<AutofillSettingsServiceAbstraction>;
  const mockUserId = Utils.newGuid() as UserId;
  const accountService: FakeAccountService = mockAccountServiceWith(mockUserId);
  const fakeStateProvider: FakeStateProvider = new FakeStateProvider(accountService);
  let domainSettingsService: DomainSettingsService;
  let scriptInjectorService: BrowserScriptInjectorService;
  const totpService = mock<TotpService>();
  const eventCollectionService = mock<EventCollectionService>();
  const logService = mock<LogService>();
  const policyService = mock<PolicyService>();
  const userVerificationService = mock<UserVerificationService>();
  const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
  const platformUtilsService = mock<PlatformUtilsService>();
  let activeAccountStatusMock$: BehaviorSubject<AuthenticationStatus>;
  let authService: MockProxy<AuthService>;
  let configService: MockProxy<ConfigService>;
  let enableRoutingAnimationMock$: BehaviorSubject<boolean>;
  let enableAutofillAnimationMock$: BehaviorSubject<boolean>;
  let enableInlineMenuAnimationMock$: BehaviorSubject<boolean>;
  let enableNotificationAnimationMock$: BehaviorSubject<boolean>;
  let animationControlService: MockProxy<AnimationControlService>;
  let enableChangedPasswordPromptMock$: BehaviorSubject<boolean>;
  let enableAddedLoginPromptMock$: BehaviorSubject<boolean>;
  let userNotificationsSettings: MockProxy<UserNotificationSettingsServiceAbstraction>;
  let messageListener: MockProxy<MessageListener>;
  const autofillLifecycleService = mock<AutofillLifecycleService>();

  beforeEach(() => {
    configService = mock<ConfigService>();

    const mockEnvironment = mock<Environment>();
    mockEnvironment.getApiUrl.mockReturnValue("https://api.bitwarden.com");
    const environmentService = mock<EnvironmentService>();
    environmentService.environment$ = new BehaviorSubject(mockEnvironment);

    authService = mock<AuthService>();
    authService.authStatusFor$.mockReturnValue(of(AuthenticationStatus.Unlocked));

    // fillAssistPolicy$ (feeding resolvedEnableFillAssist$) subscribes to
    // policyService.policiesByType$; default the mock to an empty stream.
    policyService.policiesByType$.mockReturnValue(of([]));

    // resolvedEnableFillAssist$ also subscribes to configService.getFeatureFlag$
    // for FillAssistDefaultOn; default to a cold `false` stream.
    configService.getFeatureFlag$.mockReturnValue(of(false));

    // Initialize domainSettingsService BEFORE it's used
    domainSettingsService = new DefaultDomainSettingsService(
      fakeStateProvider,
      policyService,
      accountService,
      configService,
      environmentService,
      authService,
    );
    domainSettingsService.equivalentDomains$ = of(mockEquivalentDomains);

    scriptInjectorService = new BrowserScriptInjectorService(
      domainSettingsService,
      platformUtilsService,
      logService,
    );
    inlineMenuVisibilityMock$ = new BehaviorSubject(AutofillOverlayVisibility.OnFieldFocus);
    showInlineMenuCardsMock$ = new BehaviorSubject(false);
    showInlineMenuIdentitiesMock$ = new BehaviorSubject(false);
    autofillSettingsService = mock<AutofillSettingsServiceAbstraction>();
    autofillSettingsService.inlineMenuVisibility$ = inlineMenuVisibilityMock$;
    autofillSettingsService.showInlineMenuCards$ = showInlineMenuCardsMock$;
    autofillSettingsService.showInlineMenuIdentities$ = showInlineMenuIdentitiesMock$;
    autofillSettingsService.autofillOnPageLoad$ = of(true);
    activeAccountStatusMock$ = new BehaviorSubject(AuthenticationStatus.Unlocked);
    authService = mock<AuthService>();
    authService.activeAccountStatus$ = activeAccountStatusMock$;
    messageListener = mock<MessageListener>();
    enableRoutingAnimationMock$ = new BehaviorSubject(true);
    enableAutofillAnimationMock$ = new BehaviorSubject(true);
    enableInlineMenuAnimationMock$ = new BehaviorSubject(true);
    enableNotificationAnimationMock$ = new BehaviorSubject(true);
    animationControlService = mock<AnimationControlService>();
    animationControlService.enableRoutingAnimation$ = enableRoutingAnimationMock$;
    animationControlService.enableAutofillAnimation$ = enableAutofillAnimationMock$;
    animationControlService.enableNotificationAnimation$ = enableNotificationAnimationMock$;
    animationControlService.enableInlineMenuAnimation$ = enableInlineMenuAnimationMock$;
    enableChangedPasswordPromptMock$ = new BehaviorSubject(true);
    enableAddedLoginPromptMock$ = new BehaviorSubject(true);
    userNotificationsSettings = mock<UserNotificationSettingsServiceAbstraction>();
    userNotificationsSettings.enableChangedPasswordPrompt$ = enableChangedPasswordPromptMock$;
    userNotificationsSettings.enableAddedLoginPrompt$ = enableAddedLoginPromptMock$;
    autofillService = new AutofillService(
      cipherService,
      autofillSettingsService,
      totpService,
      eventCollectionService,
      logService,
      domainSettingsService,
      userVerificationService,
      billingAccountProfileStateService,
      scriptInjectorService,
      accountService,
      authService,
      userNotificationsSettings,
      messageListener,
      animationControlService,
      autofillLifecycleService,
    );
    jest.spyOn(BrowserApi, "tabSendMessage");
  });

  afterEach(() => {
    jest.clearAllMocks();
    mockReset(cipherService);
  });

  describe("collectPageDetailsFromTab$", () => {
    const tab = mock<chrome.tabs.Tab>({ id: 1, url: "https://www.example.com" });
    const messages = new Subject<CollectPageDetailsResponseMessage>();

    function mockCollectPageDetailsResponseMessage(
      tab: chrome.tabs.Tab,
      webExtSender: chrome.runtime.MessageSender = mock<chrome.runtime.MessageSender>(),
      sender: string = AutofillMessageSender.collectPageDetailsFromTabObservable,
    ): CollectPageDetailsResponseMessage {
      // The browser-authoritative sender is stamped by the runtime-message ingest, not
      // carried in the message body, so mirror that here rather than setting a property.
      return stampWebExtSender(
        mock<CollectPageDetailsResponseMessage>({
          tab,
          sender,
        }),
        webExtSender,
      );
    }

    beforeEach(() => {
      messageListener.messages$.mockReturnValue(messages.asObservable());
    });

    it("sends a `collectPageDetails` message to the passed tab", () => {
      autofillService.collectPageDetailsFromTab$(tab);

      expect(BrowserApi.tabSendMessage).toHaveBeenCalledWith(
        tab,
        {
          command: AutofillMessageCommand.collectPageDetails,
          sender: AutofillMessageSender.collectPageDetailsFromTabObservable,
          tab,
        },
        undefined,
        true,
      );
    });

    it("scopes the send to the given frame", () => {
      autofillService.collectPageDetailsFromTab$(tab, 2);

      expect(BrowserApi.tabSendMessage).toHaveBeenCalledWith(
        tab,
        {
          command: AutofillMessageCommand.collectPageDetails,
          sender: AutofillMessageSender.collectPageDetailsFromTabObservable,
          tab,
        },
        { frameId: 2 },
        true,
      );
    });

    it("admits only the scoped frame's response, not a concurrent collection on another frame", async () => {
      const scopedSender = mock<chrome.runtime.MessageSender>({ tab, frameId: 2 });
      const otherSender = mock<chrome.runtime.MessageSender>({ tab, frameId: 3 });

      const tracker = subscribeTo(autofillService.collectPageDetailsFromTab$(tab, 2));
      const pausePromise = tracker.pauseUntilReceived(1);

      messages.next(mockCollectPageDetailsResponseMessage(tab, otherSender));
      messages.next(mockCollectPageDetailsResponseMessage(tab, scopedSender));

      await pausePromise;

      expect(tracker.emissions[0].length).toBe(1);
      expect(tracker.emissions[0][0].frameId).toBe(2);
    });

    it("builds an array of page details from received `collectPageDetailsResponse` messages", async () => {
      const topLevelSender = mock<chrome.runtime.MessageSender>({ tab, frameId: 0 });
      const subFrameSender = mock<chrome.runtime.MessageSender>({ tab, frameId: 1 });

      const tracker = subscribeTo(autofillService.collectPageDetailsFromTab$(tab));
      const pausePromise = tracker.pauseUntilReceived(2);

      messages.next(mockCollectPageDetailsResponseMessage(tab, topLevelSender));
      messages.next(mockCollectPageDetailsResponseMessage(tab, subFrameSender));

      await pausePromise;

      expect(tracker.emissions[1].length).toBe(2);
    });

    it("ignores messages from a different tab", async () => {
      const otherTab = mock<chrome.tabs.Tab>({ id: 2 });

      const tracker = subscribeTo(autofillService.collectPageDetailsFromTab$(tab));
      const pausePromise = tracker.pauseUntilReceived(1);

      messages.next(mockCollectPageDetailsResponseMessage(tab));
      messages.next(mockCollectPageDetailsResponseMessage(otherTab));

      await pausePromise;

      expect(tracker.emissions[1]).toBeUndefined();
    });

    it("drops page details from a message with no stamped sender", async () => {
      // A message that never passed through the runtime-message ingest carries no
      // symbol-stamped sender, so it must not be attributed to a frame — fail closed.
      const unstamped: CollectPageDetailsResponseMessage = {
        tab,
        details: mock<AutofillPageDetails>(),
        sender: AutofillMessageSender.collectPageDetailsFromTabObservable,
      };

      const tracker = subscribeTo(autofillService.collectPageDetailsFromTab$(tab));
      const pausePromise = tracker.pauseUntilReceived(1);

      messages.next(unstamped);

      await pausePromise;

      expect(tracker.emissions[0]).toEqual([]);
    });

    it("ignores messages from a different sender", async () => {
      const tracker = subscribeTo(autofillService.collectPageDetailsFromTab$(tab));
      const pausePromise = tracker.pauseUntilReceived(1);

      messages.next(mockCollectPageDetailsResponseMessage(tab));
      messages.next(
        mockCollectPageDetailsResponseMessage(
          tab,
          mock<chrome.runtime.MessageSender>(),
          "some-other-sender",
        ),
      );

      await pausePromise;

      expect(tracker.emissions[1]).toBeUndefined();
    });

    it("returns an empty array when the tab.url is empty", async () => {
      const tracker = subscribeTo(autofillService.collectPageDetailsFromTab$({ ...tab, url: "" }));

      await tracker.pauseUntilReceived(1);

      expect(tracker.emissions[0]).toEqual([]);
    });

    it("returns an empty array when the `BrowserApi.tabSendMessage` throws an error", async () => {
      (BrowserApi.tabSendMessage as jest.Mock).mockRejectedValueOnce(undefined);

      const tracker = subscribeTo(autofillService.collectPageDetailsFromTab$(tab));

      await tracker.pauseUntilReceived(1);

      expect(tracker.emissions[0]).toEqual([]);
    });

    ["moz-extension://", "chrome-extension://", "safari-web-extension://"].forEach(
      (extensionPrefix) => {
        it(`returns an empty array when the tab.url starts with ${extensionPrefix}`, async () => {
          const tracker = subscribeTo(
            autofillService.collectPageDetailsFromTab$({
              ...tab,
              url: `${extensionPrefix}/3e42342/popup/index.html`,
            }),
          );

          await tracker.pauseUntilReceived(1);

          expect(tracker.emissions[0]).toEqual([]);
        });
      },
    );
  });

  describe("loadAutofillScriptsOnInstall", () => {
    let tab1: chrome.tabs.Tab;
    let tab2: chrome.tabs.Tab;
    let tab3: chrome.tabs.Tab;

    beforeEach(() => {
      tab1 = createChromeTabMock({ id: 1, url: "https://some-url.com" });
      tab2 = createChromeTabMock({ id: 2, url: "http://some-url.com" });
      tab3 = createChromeTabMock({ id: 3, url: "chrome-extension://some-extension-route" });
      jest.spyOn(BrowserApi, "tabsQuery").mockResolvedValueOnce([tab1, tab2]);
      jest
        .spyOn(BrowserApi, "getAllFrameDetails")
        .mockResolvedValue([mock<chrome.webNavigation.GetAllFrameResultDetails>({ frameId: 0 })]);
      jest
        .spyOn(autofillService, "getInlineMenuVisibility")
        .mockResolvedValue(AutofillOverlayVisibility.OnFieldFocus);
      jest.spyOn(autofillService, "getAutofillOnPageLoad").mockResolvedValue(true);
    });

    it("queries all browser tabs and injects the autofill scripts into them", async () => {
      jest.spyOn(autofillService, "injectAutofillScripts");

      await autofillService.loadAutofillScriptsOnInstall();
      await flushPromises();

      expect(BrowserApi.tabsQuery).toHaveBeenCalledWith({});
      expect(autofillService.injectAutofillScripts).toHaveBeenCalledWith(tab1, 0, false);
      expect(autofillService.injectAutofillScripts).toHaveBeenCalledWith(tab2, 0, false);
    });

    it("skips injecting scripts into tabs that do not have an http(s) protocol", async () => {
      jest.spyOn(autofillService, "injectAutofillScripts");

      await autofillService.loadAutofillScriptsOnInstall();

      expect(BrowserApi.tabsQuery).toHaveBeenCalledWith({});
      expect(autofillService.injectAutofillScripts).not.toHaveBeenCalledWith(tab3);
    });

    describe("handle inline menu visibility change", () => {
      beforeEach(async () => {
        await autofillService.loadAutofillScriptsOnInstall();
        jest.spyOn(BrowserApi, "tabsQuery").mockResolvedValue([tab1, tab2]);
        jest.spyOn(BrowserApi, "tabSendMessageData").mockImplementation();
        jest.spyOn(autofillService, "reloadAutofillScripts").mockImplementation();
      });

      it("returns early if the setting is being initialized", async () => {
        await flushPromises();

        expect(BrowserApi.tabsQuery).toHaveBeenCalledTimes(1);
        expect(BrowserApi.tabSendMessageData).not.toHaveBeenCalled();
      });

      it("returns early if the previous setting is equivalent to the new setting", async () => {
        inlineMenuVisibilityMock$.next(AutofillOverlayVisibility.OnFieldFocus);
        await flushPromises();

        expect(BrowserApi.tabsQuery).toHaveBeenCalledTimes(1);
        expect(BrowserApi.tabSendMessageData).not.toHaveBeenCalled();
      });

      describe("reloads the autofill scripts", () => {
        it("when changing the inline menu from a disabled setting to an enabled setting", async () => {
          inlineMenuVisibilityMock$.next(AutofillOverlayVisibility.Off);
          inlineMenuVisibilityMock$.next(AutofillOverlayVisibility.OnFieldFocus);
          await flushPromises();

          expect(autofillService.reloadAutofillScripts).toHaveBeenCalled();
        });

        it("when changing the inline menu from a enabled setting to a disabled setting", async () => {
          inlineMenuVisibilityMock$.next(AutofillOverlayVisibility.OnFieldFocus);
          inlineMenuVisibilityMock$.next(AutofillOverlayVisibility.Off);
          await flushPromises();

          expect(autofillService.reloadAutofillScripts).toHaveBeenCalled();
        });
      });
    });
  });

  describe("reloadAutofillScripts", () => {
    it("retires all frames through the lifecycle service and re-injects the autofill scripts", () => {
      jest.spyOn(autofillService as any, "injectAutofillScriptsInAllTabs");

      void autofillService.reloadAutofillScripts();

      expect(autofillLifecycleService.retireAllFrames).toHaveBeenCalled();
      expect(autofillService["injectAutofillScriptsInAllTabs"]).toHaveBeenCalled();
    });
  });

  describe("injectAutofillScripts", () => {
    const autofillBootstrapScript = "bootstrap-autofill.js";
    const autofillOverlayBootstrapScript = "bootstrap-autofill-overlay.js";
    const autofillOverlayMenuBootstrapScript = "bootstrap-autofill-overlay-menu.js";
    const autofillOverlayNotificationsBootstrapScript =
      "bootstrap-autofill-overlay-notifications.js";
    const defaultAutofillScripts = ["autofiller.js", "contextMenuHandler.js"];
    const defaultExecuteScriptOptions = { runAt: "document_start" };
    let tabMock: chrome.tabs.Tab;
    let sender: chrome.runtime.MessageSender;

    beforeEach(() => {
      configService.getFeatureFlag.mockImplementation(
        async (_feature) => true as FeatureFlagValueType<any>,
      );
      tabMock = createChromeTabMock();
      sender = { tab: tabMock, frameId: 1 };
      jest.spyOn(BrowserApi, "getTab").mockImplementation(async () => tabMock);
      jest.spyOn(BrowserApi, "executeScriptInTab").mockImplementation();
      jest
        .spyOn(autofillService, "getInlineMenuVisibility")
        .mockResolvedValue(AutofillOverlayVisibility.OnFieldFocus);
      jest.spyOn(autofillService, "getAutofillOnPageLoad").mockResolvedValue(true);
    });

    it("accepts an extension message sender and injects the autofill scripts into the tab of the sender", async () => {
      enableChangedPasswordPromptMock$.next(false);
      enableAddedLoginPromptMock$.next(false);

      await autofillService.injectAutofillScripts(sender.tab, sender.frameId, true);

      [autofillOverlayMenuBootstrapScript, ...defaultAutofillScripts].forEach((scriptName) => {
        expect(BrowserApi.executeScriptInTab).toHaveBeenCalledWith(tabMock.id, {
          file: `content/${scriptName}`,
          frameId: sender.frameId,
          ...defaultExecuteScriptOptions,
        });
      });
    });

    it("skips injecting autofiller script when autofill on load setting is disabled", async () => {
      jest.spyOn(autofillService, "getAutofillOnPageLoad").mockResolvedValue(false);

      await autofillService.injectAutofillScripts(sender.tab, sender.frameId, true);

      expect(BrowserApi.executeScriptInTab).not.toHaveBeenCalledWith(tabMock.id, {
        file: "content/autofiller.js",
        frameId: sender.frameId,
        ...defaultExecuteScriptOptions,
      });
    });

    it("skips injecting the autofiller script when the user's account is not unlocked", async () => {
      activeAccountStatusMock$.next(AuthenticationStatus.Locked);

      await autofillService.injectAutofillScripts(sender.tab, sender.frameId, true);

      expect(BrowserApi.executeScriptInTab).not.toHaveBeenCalledWith(tabMock.id, {
        file: "content/autofiller.js",
        frameId: sender.frameId,
        ...defaultExecuteScriptOptions,
      });
    });

    it("will inject the bootstrap-autofill-overlay script if the user has the autofill overlay enabled", async () => {
      await autofillService.injectAutofillScripts(sender.tab, sender.frameId);

      expect(BrowserApi.executeScriptInTab).toHaveBeenCalledWith(tabMock.id, {
        file: `content/${autofillOverlayBootstrapScript}`,
        frameId: sender.frameId,
        ...defaultExecuteScriptOptions,
      });
      expect(BrowserApi.executeScriptInTab).not.toHaveBeenCalledWith(tabMock.id, {
        file: `content/${autofillBootstrapScript}`,
        frameId: sender.frameId,
        ...defaultExecuteScriptOptions,
      });
    });

    it("will inject the overlay script if the user does not have the autofill overlay enabled", async () => {
      jest
        .spyOn(autofillService, "getInlineMenuVisibility")
        .mockResolvedValue(AutofillOverlayVisibility.Off);

      await autofillService.injectAutofillScripts(sender.tab, sender.frameId);
      expect(BrowserApi.executeScriptInTab).not.toHaveBeenCalledWith(tabMock.id, {
        file: `content/${autofillOverlayBootstrapScript}`,
        frameId: sender.frameId,
        ...defaultExecuteScriptOptions,
      });
    });

    it("will inject the bootstrap-autofill-overlay-notifications script if the user has the notification bar turned on but does not have the inline menu turned on", async () => {
      jest
        .spyOn(autofillService, "getInlineMenuVisibility")
        .mockResolvedValue(AutofillOverlayVisibility.Off);
      enableChangedPasswordPromptMock$.next(true);

      await autofillService.injectAutofillScripts(sender.tab, sender.frameId);

      expect(BrowserApi.executeScriptInTab).toHaveBeenCalledWith(tabMock.id, {
        file: `content/${autofillOverlayNotificationsBootstrapScript}`,
        frameId: sender.frameId,
        ...defaultExecuteScriptOptions,
      });
    });

    it("injects the content-message-handler script if not injecting on page load", async () => {
      await autofillService.injectAutofillScripts(sender.tab, sender.frameId, false);

      expect(BrowserApi.executeScriptInTab).toHaveBeenCalledWith(tabMock.id, {
        file: "content/content-message-handler.js",
        frameId: 0,
        ...defaultExecuteScriptOptions,
      });
    });

    it("hands the injected frame to the lifecycle service to begin monitoring", async () => {
      await autofillService.injectAutofillScripts(sender.tab, sender.frameId, true);

      expect(autofillLifecycleService.startMonitoringFrame).toHaveBeenCalledWith(
        sender.tab,
        sender.frameId,
      );
    });
  });

  describe("getFormsWithPasswordFields", () => {
    let pageDetailsMock: AutofillPageDetails;

    beforeEach(() => {
      pageDetailsMock = createAutofillPageDetailsMock();
    });

    it("returns an empty FormData array if no password fields are found", () => {
      jest.spyOn(AutofillService, "loadPasswordFields");

      const formData = autofillService.getFormsWithPasswordFields(pageDetailsMock);

      expect(AutofillService.loadPasswordFields).toHaveBeenCalledWith(
        pageDetailsMock,
        true,
        true,
        false,
        true,
        undefined,
      );
      expect(formData).toStrictEqual([]);
    });

    it("returns an FormData array containing a form with it's autofill data", () => {
      const usernameInputField = createAutofillFieldMock({
        opid: "username-field",
        form: "validFormId",
        elementNumber: 1,
      });
      const passwordInputField = createAutofillFieldMock({
        opid: "password-field",
        type: "password",
        form: "validFormId",
        elementNumber: 2,
      });
      pageDetailsMock.fields = [usernameInputField, passwordInputField];

      const formData = autofillService.getFormsWithPasswordFields(pageDetailsMock);

      expect(formData).toStrictEqual([
        {
          form: pageDetailsMock.forms.validFormId,
          password: pageDetailsMock.fields[1],
          passwords: [pageDetailsMock.fields[1]],
          username: pageDetailsMock.fields[0],
        },
      ]);
    });

    it("narrows down three passwords that are present on a page to a single password field to autofill when only one form element is present on the page", () => {
      const usernameInputField = createAutofillFieldMock({
        opid: "username-field",
        form: "validFormId",
        elementNumber: 1,
      });
      const passwordInputField = createAutofillFieldMock({
        opid: "password-field",
        type: "password",
        form: "validFormId",
        elementNumber: 2,
      });
      const secondPasswordInputField = createAutofillFieldMock({
        opid: "another-password-field",
        type: "password",
        form: undefined,
        elementNumber: 3,
      });
      const thirdPasswordInputField = createAutofillFieldMock({
        opid: "a-third-password-field",
        type: "password",
        form: undefined,
        elementNumber: 4,
      });
      pageDetailsMock.fields = [
        usernameInputField,
        passwordInputField,
        secondPasswordInputField,
        thirdPasswordInputField,
      ];

      const formData = autofillService.getFormsWithPasswordFields(pageDetailsMock);

      expect(formData).toStrictEqual([
        {
          form: pageDetailsMock.forms.validFormId,
          password: pageDetailsMock.fields[1],
          passwords: [
            pageDetailsMock.fields[1],
            { ...pageDetailsMock.fields[2], form: pageDetailsMock.fields[1].form },
            { ...pageDetailsMock.fields[3], form: pageDetailsMock.fields[1].form },
          ],
          username: pageDetailsMock.fields[0],
        },
      ]);
    });

    it("will check for a hidden username field", () => {
      const usernameInputField = createAutofillFieldMock({
        opid: "username-field",
        form: "validFormId",
        elementNumber: 1,
        isViewable: false,
        readonly: true,
      });
      const passwordInputField = createAutofillFieldMock({
        opid: "password-field",
        type: "password",
        form: "validFormId",
        elementNumber: 2,
      });
      pageDetailsMock.fields = [usernameInputField, passwordInputField];
      jest.spyOn(autofillService as any, "findUsernameField");

      const formData = autofillService.getFormsWithPasswordFields(pageDetailsMock);

      expect(autofillService["findUsernameField"]).toHaveBeenCalledWith(
        pageDetailsMock,
        passwordInputField,
        true,
        true,
        false,
      );
      expect(formData).toStrictEqual([
        {
          form: pageDetailsMock.forms.validFormId,
          password: pageDetailsMock.fields[1],
          passwords: [pageDetailsMock.fields[1]],
          username: pageDetailsMock.fields[0],
        },
      ]);
    });

    it("includes forms with password but no detectable username field with username: null", () => {
      const passwordInputField = createAutofillFieldMock({
        opid: "password-field",
        type: "password",
        form: "validFormId",
        elementNumber: 1,
      });
      pageDetailsMock.fields = [passwordInputField];
      jest.spyOn(AutofillService, "loadPasswordFields").mockReturnValueOnce([passwordInputField]);

      const formData = autofillService.getFormsWithPasswordFields(pageDetailsMock);

      expect(formData).toHaveLength(1);
      expect(formData[0].form).toBe(pageDetailsMock.forms.validFormId);
      expect(formData[0].password).toBe(passwordInputField);
      expect(formData[0].passwords).toEqual([passwordInputField]);
      expect(formData[0].username).toBeNull();
    });
  });

  describe("doAutoFill", () => {
    let autofillOptions: AutoFillOptions;

    beforeEach(() => {
      autofillOptions = {
        cipher: mock<CipherView>({
          id: "cipherId",
          type: CipherType.Login,
        }),
        pageDetails: [
          {
            frameId: 1,
            tab: createChromeTabMock(),
            details: createAutofillPageDetailsMock({
              fields: [
                createAutofillFieldMock({
                  opid: "username-field",
                  form: "validFormId",
                  elementNumber: 1,
                }),
                createAutofillFieldMock({
                  opid: "password-field",
                  type: "password",
                  form: "validFormId",
                  elementNumber: 2,
                }),
              ],
            }),
          },
        ],
        tab: createChromeTabMock(),
      };
      autofillOptions.cipher.fields = [mock<FieldView>({ name: "username" })];
      autofillOptions.cipher.login.matchesUri = jest.fn().mockReturnValue(true);
      autofillOptions.cipher.login.username = "username";
      autofillOptions.cipher.login.password = "password";

      jest.spyOn(autofillService, "getDefaultUriMatchStrategy").mockResolvedValue(0);
    });

    describe("given a set of autofill options that are incomplete", () => {
      it("reports no fill if the tab is not provided", async () => {
        autofillOptions.tab = undefined;

        expect(await autofillService.doAutoFill(autofillOptions)).toEqual({
          outcome: AutofillOutcome.Denied,
        });
      });

      it("reports no fill if the cipher is not provided", async () => {
        autofillOptions.cipher = undefined;

        expect(await autofillService.doAutoFill(autofillOptions)).toEqual({
          outcome: AutofillOutcome.Denied,
        });
      });

      it("reports no fill if the page details are not provided", async () => {
        autofillOptions.pageDetails = undefined;

        expect(await autofillService.doAutoFill(autofillOptions)).toEqual({
          outcome: AutofillOutcome.Denied,
        });
      });

      it("reports no fill if the page details are empty", async () => {
        autofillOptions.pageDetails = [];

        expect(await autofillService.doAutoFill(autofillOptions)).toEqual({
          outcome: AutofillOutcome.Denied,
        });
      });

      // One refused frame does not undo a credential placed in another: the fill happened, and the
      // caller needs to know it happened.
      it("reports a fill when another frame was refused", async () => {
        jest
          .spyOn(billingAccountProfileStateService, "hasPremiumFromAnySource$")
          .mockImplementation(() => of(true));
        autofillOptions.pageDetails.push({
          ...autofillOptions.pageDetails[0],
          frameId: 2,
          tab: createChromeTabMock({ url: "https://a-different-url.com" }),
        });

        expect(await autofillService.doAutoFill(autofillOptions)).toEqual({
          outcome: AutofillOutcome.Filled,
          totp: undefined,
        });
      });

      // Page details describing a different page than the target mean the cipher was chosen
      // against something the frame no longer shows, so the fill is refused rather than empty.
      it("refuses the fill when the page details describe a different page", async () => {
        autofillOptions.tab.url = "https://a-different-url.com";
        autofillOptions.cipher.login.totp = "totp-seed";
        autofillOptions.cipher.organizationUseTotp = true;
        jest
          .spyOn(billingAccountProfileStateService, "hasPremiumFromAnySource$")
          .mockImplementation(() => of(true));
        jest.spyOn(autofillService, "getShouldAutoCopyTotp").mockResolvedValue(true);
        totpService.getCode$.mockReturnValue(of({ code: "123456", period: 30 }));

        // A refusal releases nothing, so no code rides along even though policy would allow one.
        expect(await autofillService.doAutoFill(autofillOptions)).toEqual({
          outcome: AutofillOutcome.Denied,
        });
      });
    });

    it("will autofill login data for a page", async () => {
      jest.spyOn(autofillService as any, "generateFillScript");
      jest.spyOn(autofillService as any, "generateLoginFillScript");
      jest.spyOn(logService, "info");
      jest.spyOn(cipherService, "updateLastUsedDate");
      jest.spyOn(eventCollectionService, "collect");

      const autofillResult = await autofillService.doAutoFill(autofillOptions);

      const currentAutofillPageDetails = autofillOptions.pageDetails[0];
      expect(autofillService["generateFillScript"]).toHaveBeenCalledWith(
        currentAutofillPageDetails.details,
        {
          skipUsernameOnlyFill: autofillOptions.skipUsernameOnlyFill || false,
          onlyEmptyFields: autofillOptions.onlyEmptyFields || false,
          fillNewPassword: autofillOptions.fillNewPassword || false,
          allowTotpAutofill: autofillOptions.allowTotpAutofill || false,
          autoSubmitLogin: autofillOptions.allowTotpAutofill || false,
          cipher: autofillOptions.cipher,
          canAccessTotp: true,
          tabUrl: autofillOptions.tab.url,
          defaultUriMatch: 0,
        },
      );
      expect(autofillService["generateLoginFillScript"]).toHaveBeenCalled();
      expect(logService.info).not.toHaveBeenCalled();
      expect(cipherService.updateLastUsedDate).toHaveBeenCalledWith(
        autofillOptions.cipher.id,
        mockUserId,
      );
      expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
        autofillOptions.pageDetails[0].tab.id,
        {
          command: "fillForm",
          fillScript: {
            properties: {
              delay_between_operations: 20,
            },
            requiresInsecurePageConfirmation: false,
            script: [
              ["click_on_opid", "username-field"],
              ["focus_by_opid", "username-field"],
              ["fill_by_opid", "username-field", "username"],
              ["click_on_opid", "password-field"],
              ["focus_by_opid", "password-field"],
              ["fill_by_opid", "password-field", "password"],
              ["focus_by_opid", "password-field"],
            ],
            untrustedIframe: false,
          },
          url: currentAutofillPageDetails.tab.url,
          pageDetailsUrl: "url",
          showAnimations: true,
        },
        {
          frameId: currentAutofillPageDetails.frameId,
        },
        expect.any(Function),
      );
      expect(eventCollectionService.collect).toHaveBeenCalledWith(
        EventType.Cipher_ClientAutofilled,
        autofillOptions.cipher.id,
      );
      expect(autofillResult).toEqual({ outcome: AutofillOutcome.Filled });
    });

    it("sends showAnimations as false when enableAutofillAnimation$ emits false", async () => {
      enableAutofillAnimationMock$.next(false);

      await autofillService.doAutoFill(autofillOptions);

      const currentAutofillPageDetails = autofillOptions.pageDetails[0];
      expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
        currentAutofillPageDetails.tab.id,
        expect.objectContaining({
          command: "fillForm",
          showAnimations: false,
        }),
        { frameId: currentAutofillPageDetails.frameId },
        expect.any(Function),
      );
    });

    it("will autofill card data for a page", async () => {
      autofillOptions.cipher.type = CipherType.Card;
      autofillOptions.cipher.card = mock<CardView>({
        cardholderName: "cardholderName",
      });
      autofillOptions.pageDetails[0].details.fields = [
        createAutofillFieldMock({
          opid: "cardholderName",
          form: "validFormId",
          elementNumber: 2,
          autoCompleteType: "cc-name",
        }),
      ];
      jest.spyOn(autofillService as any, "generateCardFillScript");
      jest.spyOn(eventCollectionService, "collect");

      await autofillService.doAutoFill(autofillOptions);

      expect(autofillService["generateCardFillScript"]).toHaveBeenCalled();
      expect(chrome.tabs.sendMessage).toHaveBeenCalled();
      expect(eventCollectionService.collect).toHaveBeenCalledWith(
        EventType.Cipher_ClientAutofilled,
        autofillOptions.cipher.id,
      );
    });

    it("will autofill identity data for a page", async () => {
      autofillOptions.cipher.type = CipherType.Identity;
      autofillOptions.cipher.identity = mock<IdentityView>({
        firstName: "firstName",
        middleName: "middleName",
        lastName: "lastName",
      });
      autofillOptions.pageDetails[0].details.fields = [
        createAutofillFieldMock({
          opid: "full-name",
          form: "validFormId",
          elementNumber: 2,
          autoCompleteType: "full-name",
        }),
      ];
      jest.spyOn(autofillService as any, "generateIdentityFillScript");
      jest.spyOn(eventCollectionService, "collect");

      await autofillService.doAutoFill(autofillOptions);

      expect(autofillService["generateIdentityFillScript"]).toHaveBeenCalled();
      expect(chrome.tabs.sendMessage).toHaveBeenCalled();
      expect(eventCollectionService.collect).toHaveBeenCalledWith(
        EventType.Cipher_ClientAutofilled,
        autofillOptions.cipher.id,
      );
    });

    it("will autofill SSH key data for a page", async () => {
      autofillOptions.cipher.type = CipherType.SshKey;
      autofillOptions.cipher.sshKey = mock<SshKeyView>({
        publicKey: "ssh-ed25519 AAAApublickey",
      });
      autofillOptions.pageDetails[0].details.fields = [
        createAutofillFieldMock({
          opid: "ssh-public-key",
          form: "validFormId",
          elementNumber: 2,
          tagName: "textarea",
          placeholder: "Begins with 'ssh-rsa', 'ssh-ed25519'",
        }),
      ];
      jest.spyOn(autofillService as any, "generateSshKeyFillScript");
      jest.spyOn(eventCollectionService, "collect");

      await autofillService.doAutoFill(autofillOptions);

      expect(autofillService["generateSshKeyFillScript"]).toHaveBeenCalled();
      expect(chrome.tabs.sendMessage).toHaveBeenCalled();
      expect(eventCollectionService.collect).toHaveBeenCalledWith(
        EventType.Cipher_ClientAutofilled,
        autofillOptions.cipher.id,
      );
    });

    it("blocks autofill on an untrusted iframe", async () => {
      autofillOptions.allowUntrustedIframe = false;
      autofillOptions.cipher.login.matchesUri = jest.fn().mockReturnValueOnce(false);
      autofillOptions.cipher.login.totp = "totp-seed";
      autofillOptions.cipher.organizationUseTotp = true;
      jest.spyOn(logService, "info");
      jest.spyOn(autofillService, "getShouldAutoCopyTotp").mockResolvedValue(true);
      totpService.getCode$.mockReturnValue(of({ code: "123456", period: 30 }));

      const autofillResult = await autofillService.doAutoFill(autofillOptions);

      expect(logService.info).toHaveBeenCalledWith(
        "Autofill on page load was blocked due to an untrusted iframe.",
      );
      // An untrusted frame is refused, not empty, so no code is released for it.
      expect(autofillResult).toEqual({ outcome: AutofillOutcome.Denied });
    });

    it("allows autofill on an untrusted iframe if the passed option allowing untrusted iframes is set to true", async () => {
      autofillOptions.allowUntrustedIframe = true;
      autofillOptions.cipher.login.matchesUri = jest.fn().mockReturnValue(false);
      jest.spyOn(logService, "info");

      await autofillService.doAutoFill(autofillOptions);

      expect(logService.info).not.toHaveBeenCalledWith(
        "Autofill on page load was blocked due to an untrusted iframe.",
      );
    });

    it("skips updating the cipher's last used date if the passed options indicate that we should skip the last used cipher", async () => {
      autofillOptions.skipLastUsed = true;
      jest.spyOn(cipherService, "updateLastUsedDate");

      await autofillService.doAutoFill(autofillOptions);

      expect(cipherService.updateLastUsedDate).not.toHaveBeenCalled();
    });

    it("returns early if the fillScript cannot be generated", async () => {
      jest.spyOn(autofillService as any, "generateFillScript").mockReturnValueOnce(undefined);
      jest.spyOn(BrowserApi, "tabSendMessage");

      const autofillResult = await autofillService.doAutoFill(autofillOptions);

      expect(autofillService["generateFillScript"]).toHaveBeenCalled();
      expect(BrowserApi.tabSendMessage).not.toHaveBeenCalled();
      expect(autofillResult).toEqual({ outcome: AutofillOutcome.Absent });
    });

    it("returns a TOTP value", async () => {
      const totpCode = "123456";
      autofillOptions.cipher.login.totp = "totp";
      jest
        .spyOn(billingAccountProfileStateService, "hasPremiumFromAnySource$")
        .mockImplementation(() => of(true));
      jest.spyOn(autofillService, "getShouldAutoCopyTotp").mockResolvedValue(true);
      totpService.getCode$.mockReturnValue(of({ code: totpCode, period: 30 }));

      const autofillResult = await autofillService.doAutoFill(autofillOptions);

      expect(autofillService.getShouldAutoCopyTotp).toHaveBeenCalled();
      expect(totpService.getCode$).toHaveBeenCalledWith(autofillOptions.cipher.login.totp);
      expect(autofillResult).toEqual({
        outcome: AutofillOutcome.Filled,
        totp: totpCode,
        canAutoCopyTotp: true,
      });
    });

    it("does not return a TOTP value if the user does not have premium features", async () => {
      autofillOptions.cipher.login.totp = "totp";
      // `mock<CipherView>` auto-stubs this to a truthy function; it is a boolean on a real cipher.
      autofillOptions.cipher.organizationUseTotp = false;
      jest
        .spyOn(billingAccountProfileStateService, "hasPremiumFromAnySource$")
        .mockImplementation(() => of(false));
      jest.spyOn(autofillService, "getShouldAutoCopyTotp").mockResolvedValue(true);

      const autofillResult = await autofillService.doAutoFill(autofillOptions);

      expect(autofillService.getShouldAutoCopyTotp).not.toHaveBeenCalled();
      expect(totpService.getCode$).not.toHaveBeenCalled();
      expect(autofillResult).toEqual({ outcome: AutofillOutcome.Filled });
    });

    it("leaves the passed cipher's TOTP seed intact when the user does not have premium features", async () => {
      autofillOptions.cipher.login.totp = "totp";
      // `mock<CipherView>` auto-stubs this to a truthy function; it is a boolean on a real cipher.
      autofillOptions.cipher.organizationUseTotp = false;
      jest
        .spyOn(billingAccountProfileStateService, "hasPremiumFromAnySource$")
        .mockImplementation(() => of(false));

      await autofillService.doAutoFill(autofillOptions);

      expect(autofillOptions.cipher.login.totp).toBe("totp");
    });

    it("returns a TOTP value for a non-premium user when the organization uses TOTP", async () => {
      const totpCode = "123456";
      autofillOptions.cipher.login.totp = "totp";
      autofillOptions.cipher.organizationUseTotp = true;
      jest
        .spyOn(billingAccountProfileStateService, "hasPremiumFromAnySource$")
        .mockImplementation(() => of(false));
      jest.spyOn(autofillService, "getShouldAutoCopyTotp").mockResolvedValue(true);
      totpService.getCode$.mockReturnValue(of({ code: totpCode, period: 30 }));

      const autofillResult = await autofillService.doAutoFill(autofillOptions);

      expect(totpService.getCode$).toHaveBeenCalledWith("totp");
      expect(autofillResult).toEqual({
        outcome: AutofillOutcome.Filled,
        totp: totpCode,
        canAutoCopyTotp: true,
      });
    });

    it("reports a fill with no TOTP if the cipher type is not for a Login", async () => {
      autofillOptions.cipher.type = CipherType.Identity;
      autofillOptions.cipher.identity = mock<IdentityView>();
      // Entitlement and a seed are both present, so the cipher's type is the only thing that can
      // withhold the code.
      autofillOptions.cipher.organizationUseTotp = true;
      autofillOptions.cipher.login.totp = "totp-seed";
      jest.spyOn(autofillService, "getShouldAutoCopyTotp");

      const autofillResult = await autofillService.doAutoFill(autofillOptions);

      expect(autofillService.getShouldAutoCopyTotp).not.toHaveBeenCalled();
      expect(totpService.getCode$).not.toHaveBeenCalled();
      expect(autofillResult).toEqual({ outcome: AutofillOutcome.Filled });
    });

    it("reports a fill with no TOTP if the login does not contain a TOTP value", async () => {
      autofillOptions.cipher.login.totp = undefined;
      jest.spyOn(autofillService, "getShouldAutoCopyTotp");
      jest.spyOn(totpService, "getCode$");

      const autofillResult = await autofillService.doAutoFill(autofillOptions);

      expect(autofillService.getShouldAutoCopyTotp).not.toHaveBeenCalled();
      expect(totpService.getCode$).not.toHaveBeenCalled();
      expect(autofillResult).toEqual({ outcome: AutofillOutcome.Filled });
    });

    it("reports a fill with no TOTP if the user cannot access premium and the organization does not use TOTP", async () => {
      autofillOptions.cipher.login.totp = "totp";
      autofillOptions.cipher.organizationUseTotp = false;
      jest
        .spyOn(billingAccountProfileStateService, "hasPremiumFromAnySource$")
        .mockImplementation(() => of(false));

      const autofillResult = await autofillService.doAutoFill(autofillOptions);

      expect(autofillResult).toEqual({ outcome: AutofillOutcome.Filled });
    });

    // The preference decides whether the code may be copied without asking, not whether the
    // attempt releases one.
    it("withholds auto-copy when the user has disabled `auto TOTP copy`", async () => {
      autofillOptions.cipher.login.totp = "totp";
      autofillOptions.cipher.organizationUseTotp = true;
      jest
        .spyOn(billingAccountProfileStateService, "hasPremiumFromAnySource$")
        .mockImplementation(() => of(true));
      jest.spyOn(autofillService, "getShouldAutoCopyTotp").mockResolvedValue(false);
      totpService.getCode$.mockReturnValue(of({ code: "123456", period: 30 }));

      const autofillResult = await autofillService.doAutoFill(autofillOptions);

      expect(autofillService.getShouldAutoCopyTotp).toHaveBeenCalled();
      expect(autofillResult).toEqual({
        outcome: AutofillOutcome.Filled,
        totp: "123456",
        canAutoCopyTotp: false,
      });
    });

    it("retains targeted fields when options.focusedFieldForm is set and their form opid does not match", async () => {
      // Targeted fields (fill assist) carry no form opid. The focused-form filter must pass them
      // through alongside heuristic fields whose form matches; otherwise every targeted field on
      // the frame is stripped and the fill silently produces an empty script.
      const targetedField = createAutofillFieldMock({
        opid: "targeted-otp",
        form: undefined,
        targeted: true,
      });
      const heuristicInFocusedForm = createAutofillFieldMock({
        opid: "heuristic-in-focused-form",
        form: "focusedFormId",
        targeted: false,
      });
      const heuristicInOtherForm = createAutofillFieldMock({
        opid: "heuristic-in-other-form",
        form: "otherFormId",
        targeted: false,
      });
      autofillOptions.pageDetails[0].details.fields = [
        targetedField,
        heuristicInFocusedForm,
        heuristicInOtherForm,
      ];
      autofillOptions.focusedFieldForm = "focusedFormId";

      jest
        .spyOn(billingAccountProfileStateService, "hasPremiumFromAnySource$")
        .mockImplementation(() => of(false));
      const generateFillScriptSpy = jest
        .spyOn(autofillService as any, "generateFillScript")
        .mockResolvedValue(null);

      await autofillService.doAutoFill(autofillOptions);

      const passedDetails = generateFillScriptSpy.mock.calls[0][0] as AutofillPageDetails;
      expect(passedDetails.fields).toContain(targetedField);
      expect(passedDetails.fields).toContain(heuristicInFocusedForm);
      expect(passedDetails.fields).not.toContain(heuristicInOtherForm);
    });

    // A verification code does not depend on the page, so an attempt that placed nothing still
    // releases one. A second-factor step whose only field goes unrecognised reaches this.
    it("reports a code with an absent fill when nothing on the page could be filled", async () => {
      autofillOptions.cipher.login.totp = "totp-seed";
      autofillOptions.cipher.organizationUseTotp = true;
      autofillOptions.pageDetails[0].details.fields = [];
      jest
        .spyOn(billingAccountProfileStateService, "hasPremiumFromAnySource$")
        .mockImplementation(() => of(true));
      jest.spyOn(autofillService, "getShouldAutoCopyTotp").mockResolvedValue(true);
      totpService.getCode$.mockReturnValue(of({ code: "123456", period: 30 }));

      const autofillResult = await autofillService.doAutoFill(autofillOptions);

      expect(autofillResult).toEqual({
        outcome: AutofillOutcome.Absent,
        totp: "123456",
        canAutoCopyTotp: true,
      });
    });
  });

  describe("generateFillScript", () => {
    let defaultUsernameField: AutofillField;
    let defaultUsernameFieldView: FieldView;
    let defaultPasswordField: AutofillField;
    let defaultPasswordFieldView: FieldView;
    let pageDetail: AutofillPageDetails;
    let generateFillScriptOptions: GenerateFillScriptOptions;

    beforeEach(() => {
      defaultUsernameField = createAutofillFieldMock({
        opid: "username-field",
        form: "validFormId",
        htmlID: "username",
        elementNumber: 1,
      });
      defaultUsernameFieldView = mock<FieldView>({
        name: "username",
        value: defaultUsernameField.value,
      });
      defaultPasswordField = createAutofillFieldMock({
        opid: "password-field",
        type: "password",
        form: "validFormId",
        htmlID: "password",
        elementNumber: 2,
      });
      defaultPasswordFieldView = mock<FieldView>({
        name: "password",
        value: defaultPasswordField.value,
      });
      pageDetail = createAutofillPageDetailsMock({
        fields: [defaultUsernameField, defaultPasswordField],
      });
      generateFillScriptOptions = createGenerateFillScriptOptionsMock();
      generateFillScriptOptions.cipher.fields = [
        defaultUsernameFieldView,
        defaultPasswordFieldView,
      ];
    });

    it("returns null if the page details are not provided", async () => {
      const value = await autofillService["generateFillScript"](
        undefined,
        generateFillScriptOptions,
      );

      expect(value).toBeNull();
    });

    it("returns null if the passed options do not contain a valid cipher", async () => {
      generateFillScriptOptions.cipher = undefined;

      const value = await autofillService["generateFillScript"](
        pageDetail,
        generateFillScriptOptions,
      );

      expect(value).toBeNull();
    });

    describe("given a valid set of cipher fields and page detail fields", () => {
      it("will not attempt to fill by opid duplicate fields found within the page details", async () => {
        const duplicateUsernameField: AutofillField = createAutofillFieldMock({
          opid: "username-field",
          form: "validFormId",
          htmlID: "username",
          elementNumber: 3,
        });
        pageDetail.fields.push(duplicateUsernameField);
        jest.spyOn(generateFillScriptOptions.cipher, "linkedFieldValue");
        jest.spyOn(autofillService as any, "findMatchingFieldIndex");
        jest.spyOn(AutofillService, "fillByOpid");

        await autofillService["generateFillScript"](pageDetail, generateFillScriptOptions);

        expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
          expect.anything(),
          duplicateUsernameField,
          duplicateUsernameField.value,
        );
      });

      it("will not attempt to fill by opid fields that are not viewable and are not a `span` element", async () => {
        defaultUsernameField.viewable = false;
        jest.spyOn(AutofillService, "fillByOpid");

        await autofillService["generateFillScript"](pageDetail, generateFillScriptOptions);

        expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
          expect.anything(),
          defaultUsernameField,
          defaultUsernameField.value,
        );
      });

      it("will fill by opid fields that are not viewable but are a `span` element", async () => {
        defaultUsernameField.viewable = false;
        defaultUsernameField.tagName = "span";
        jest.spyOn(AutofillService, "fillByOpid");

        await autofillService["generateFillScript"](pageDetail, generateFillScriptOptions);

        expect(AutofillService.fillByOpid).toHaveBeenNthCalledWith(
          1,
          expect.anything(),
          defaultUsernameField,
          defaultUsernameField.value,
        );
      });

      it("will not attempt to fill by opid fields that do not contain a property that matches the field name", async () => {
        defaultUsernameField.htmlID = "does-not-match-username";
        jest.spyOn(AutofillService, "fillByOpid");

        await autofillService["generateFillScript"](pageDetail, generateFillScriptOptions);

        expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
          expect.anything(),
          defaultUsernameField,
          defaultUsernameField.value,
        );
      });

      it("will fill by opid fields that contain a property that matches the field name", async () => {
        jest.spyOn(generateFillScriptOptions.cipher, "linkedFieldValue");
        jest.spyOn(autofillService as any, "findMatchingFieldIndex");
        jest.spyOn(AutofillService, "fillByOpid");

        await autofillService["generateFillScript"](pageDetail, generateFillScriptOptions);

        expect(autofillService["findMatchingFieldIndex"]).toHaveBeenCalledTimes(2);
        expect(generateFillScriptOptions.cipher.linkedFieldValue).not.toHaveBeenCalled();
        expect(AutofillService.fillByOpid).toHaveBeenNthCalledWith(
          1,
          expect.anything(),
          defaultUsernameField,
          defaultUsernameField.value,
        );
        expect(AutofillService.fillByOpid).toHaveBeenNthCalledWith(
          2,
          expect.anything(),
          defaultPasswordField,
          defaultPasswordField.value,
        );
      });

      it("it will fill by opid fields of type Linked", async () => {
        const fieldLinkedId: LinkedIdType = LoginLinkedId.Username;
        const linkedFieldValue = "linkedFieldValue";
        defaultUsernameFieldView.type = FieldType.Linked;
        defaultUsernameFieldView.linkedId = fieldLinkedId;
        jest
          .spyOn(generateFillScriptOptions.cipher, "linkedFieldValue")
          .mockReturnValueOnce(linkedFieldValue);
        jest.spyOn(AutofillService, "fillByOpid");

        await autofillService["generateFillScript"](pageDetail, generateFillScriptOptions);

        expect(generateFillScriptOptions.cipher.linkedFieldValue).toHaveBeenCalledTimes(1);
        expect(generateFillScriptOptions.cipher.linkedFieldValue).toHaveBeenCalledWith(
          fieldLinkedId,
        );
        expect(AutofillService.fillByOpid).toHaveBeenNthCalledWith(
          1,
          expect.anything(),
          defaultUsernameField,
          linkedFieldValue,
        );
        expect(AutofillService.fillByOpid).toHaveBeenNthCalledWith(
          2,
          expect.anything(),
          defaultPasswordField,
          defaultPasswordField.value,
        );
      });

      it("will fill by opid fields of type Boolean", async () => {
        defaultUsernameFieldView.type = FieldType.Boolean;
        defaultUsernameFieldView.value = "true";
        jest.spyOn(generateFillScriptOptions.cipher, "linkedFieldValue");
        jest.spyOn(AutofillService, "fillByOpid");

        await autofillService["generateFillScript"](pageDetail, generateFillScriptOptions);

        expect(generateFillScriptOptions.cipher.linkedFieldValue).not.toHaveBeenCalled();
        expect(AutofillService.fillByOpid).toHaveBeenNthCalledWith(
          1,
          expect.anything(),
          defaultUsernameField,
          defaultUsernameFieldView.value,
        );
      });

      it("will fill by opid fields of type Boolean with a value of false if no value is provided", async () => {
        defaultUsernameFieldView.type = FieldType.Boolean;
        defaultUsernameFieldView.value = undefined;
        jest.spyOn(AutofillService, "fillByOpid");

        await autofillService["generateFillScript"](pageDetail, generateFillScriptOptions);

        expect(AutofillService.fillByOpid).toHaveBeenNthCalledWith(
          1,
          expect.anything(),
          defaultUsernameField,
          "false",
        );
      });
    });

    it("returns a fill script generated for a login autofill", async () => {
      const fillScriptMock = createAutofillScriptMock(
        {},
        { "username-field": "username-value", "password-value": "password-value" },
      );
      generateFillScriptOptions.cipher.type = CipherType.Login;
      jest
        .spyOn(autofillService as any, "generateLoginFillScript")
        .mockReturnValueOnce(fillScriptMock);

      const value = await autofillService["generateFillScript"](
        pageDetail,
        generateFillScriptOptions,
      );

      expect(autofillService["generateLoginFillScript"]).toHaveBeenCalledWith(
        {
          properties: {},
          requiresInsecurePageConfirmation: false,
          script: [
            ["click_on_opid", "username-field"],
            ["focus_by_opid", "username-field"],
            ["fill_by_opid", "username-field", "default-value"],
            ["click_on_opid", "password-field"],
            ["focus_by_opid", "password-field"],
            ["fill_by_opid", "password-field", "default-value"],
          ],
        },
        pageDetail,
        {
          "password-field": defaultPasswordField,
          "username-field": defaultUsernameField,
        },
        generateFillScriptOptions,
      );
      expect(value).toBe(fillScriptMock);
    });

    it("returns a fill script generated for a card autofill", async () => {
      const fillScriptMock = createAutofillScriptMock(
        {},
        { "first-name-field": "first-name-value", "last-name-value": "last-name-value" },
      );
      generateFillScriptOptions.cipher.type = CipherType.Card;
      jest
        .spyOn(autofillService as any, "generateCardFillScript")
        .mockReturnValueOnce(fillScriptMock);

      const value = await autofillService["generateFillScript"](
        pageDetail,
        generateFillScriptOptions,
      );

      expect(autofillService["generateCardFillScript"]).toHaveBeenCalledWith(
        {
          properties: {},
          requiresInsecurePageConfirmation: false,
          script: [
            ["click_on_opid", "username-field"],
            ["focus_by_opid", "username-field"],
            ["fill_by_opid", "username-field", "default-value"],
            ["click_on_opid", "password-field"],
            ["focus_by_opid", "password-field"],
            ["fill_by_opid", "password-field", "default-value"],
          ],
        },
        pageDetail,
        {
          "password-field": defaultPasswordField,
          "username-field": defaultUsernameField,
        },
        generateFillScriptOptions,
      );
      expect(value).toBe(fillScriptMock);
    });

    it("returns a fill script generated for an identity autofill", async () => {
      const fillScriptMock = createAutofillScriptMock(
        {},
        { "first-name-field": "first-name-value", "last-name-value": "last-name-value" },
      );
      generateFillScriptOptions.cipher.type = CipherType.Identity;
      jest
        .spyOn(autofillService as any, "generateIdentityFillScript")
        .mockReturnValueOnce(fillScriptMock);

      const value = await autofillService["generateFillScript"](
        pageDetail,
        generateFillScriptOptions,
      );

      expect(autofillService["generateIdentityFillScript"]).toHaveBeenCalledWith(
        {
          properties: {},
          requiresInsecurePageConfirmation: false,
          script: [
            ["click_on_opid", "username-field"],
            ["focus_by_opid", "username-field"],
            ["fill_by_opid", "username-field", "default-value"],
            ["click_on_opid", "password-field"],
            ["focus_by_opid", "password-field"],
            ["fill_by_opid", "password-field", "default-value"],
          ],
        },
        pageDetail,
        {
          "password-field": defaultPasswordField,
          "username-field": defaultUsernameField,
        },
        generateFillScriptOptions,
      );
      expect(value).toBe(fillScriptMock);
    });

    it("returns null if the cipher type is not for a login, card, or identity", async () => {
      generateFillScriptOptions.cipher.type = CipherType.SecureNote;

      const value = await autofillService["generateFillScript"](
        pageDetail,
        generateFillScriptOptions,
      );

      expect(value).toBeNull();
    });

    describe("when the page details contain targeted fields from targeting rules", () => {
      let targetedPageDetail: AutofillPageDetails;
      let generateTargetedFillScriptSpy: jest.SpyInstance;
      let generateLoginFillScriptSpy: jest.SpyInstance;

      beforeEach(() => {
        const targetedField = createAutofillFieldMock({
          opid: "targeted_field_0_username",
          htmlID: "username",
          fieldQualifier: "username",
          targeted: true,
        });
        targetedPageDetail = createAutofillPageDetailsMock({ fields: [targetedField] });
        generateTargetedFillScriptSpy = jest
          .spyOn(autofillService as any, "generateTargetedFillScript")
          .mockReturnValue(new AutofillScript());
        generateLoginFillScriptSpy = jest
          .spyOn(autofillService as any, "generateLoginFillScript")
          .mockReturnValue(new AutofillScript());
      });

      it("routes to the targeted fill path when the user setting is enabled", async () => {
        await domainSettingsService.setEnableFillAssist(true);

        await autofillService["generateFillScript"](targetedPageDetail, generateFillScriptOptions);

        expect(generateTargetedFillScriptSpy).toHaveBeenCalledWith(
          targetedPageDetail,
          generateFillScriptOptions,
        );
        expect(generateLoginFillScriptSpy).not.toHaveBeenCalled();
      });

      it("abandons the fill (returns null) when the user setting is disabled", async () => {
        await domainSettingsService.setEnableFillAssist(false);

        const result = await autofillService["generateFillScript"](
          targetedPageDetail,
          generateFillScriptOptions,
        );

        expect(result).toBeNull();
        expect(generateTargetedFillScriptSpy).not.toHaveBeenCalled();
        expect(generateLoginFillScriptSpy).not.toHaveBeenCalled();
      });
    });
  });

  describe("generateTargetedFillScript", () => {
    const buildTargetedPageDetails = (fields: AutofillField[]) =>
      createAutofillPageDetailsMock({ fields });

    const buildTargetedField = (overrides: Partial<AutofillField>) =>
      createAutofillFieldMock({
        targeted: true,
        ...overrides,
      });

    it("skips newPassword fields for a normal Login cipher fill (avoids leaking current password)", async () => {
      const newPasswordField = buildTargetedField({
        opid: "targeted_field_0_newPassword_0",
        type: "password",
        fieldQualifier: AutofillTargetingRuleTypes.newPassword,
      });
      const options = createGenerateFillScriptOptionsMock();
      options.cipher.type = CipherType.Login;
      options.cipher.login = mock<LoginView>({ password: "stored-password", uris: [] });
      options.inlineMenuFillType = CipherType.Login;

      const result = await autofillService["generateTargetedFillScript"](
        buildTargetedPageDetails([newPasswordField]),
        options,
      );

      expect(result).toBeNull();
    });

    it("fills newPassword fields with the cipher password when inlineMenuFillType is PasswordGeneration", async () => {
      const newPasswordField = buildTargetedField({
        opid: "targeted_field_0_newPassword_0",
        type: "password",
        fieldQualifier: AutofillTargetingRuleTypes.newPassword,
      });
      const confirmNewPasswordField = buildTargetedField({
        opid: "targeted_field_0_newPassword_1",
        type: "password",
        fieldQualifier: AutofillTargetingRuleTypes.newPassword,
      });
      const options = createGenerateFillScriptOptionsMock();
      options.cipher.type = CipherType.Login;
      options.cipher.login = mock<LoginView>({ password: "generated-pass", uris: [] });
      options.inlineMenuFillType = InlineMenuFillTypes.PasswordGeneration;
      jest.spyOn(AutofillService, "fillByOpid");

      const result = await autofillService["generateTargetedFillScript"](
        buildTargetedPageDetails([newPasswordField, confirmNewPasswordField]),
        options,
      );

      expect(result).not.toBeNull();
      expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
        expect.anything(),
        newPasswordField,
        "generated-pass",
      );
      expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
        expect.anything(),
        confirmNewPasswordField,
        "generated-pass",
      );
    });

    it("fills the current-password field via the standard mapping even on a PasswordGeneration fill", async () => {
      const passwordField = buildTargetedField({
        opid: "targeted_field_0_password_0",
        type: "password",
        fieldQualifier: AutofillTargetingRuleTypes.password,
      });
      const options = createGenerateFillScriptOptionsMock();
      options.cipher.type = CipherType.Login;
      options.cipher.login = mock<LoginView>({ password: "stored-password", uris: [] });
      options.inlineMenuFillType = InlineMenuFillTypes.PasswordGeneration;
      jest.spyOn(AutofillService, "fillByOpid");

      await autofillService["generateTargetedFillScript"](
        buildTargetedPageDetails([passwordField]),
        options,
      );

      expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
        expect.anything(),
        passwordField,
        "stored-password",
      );
    });

    it("fills an email-only account-login form's email field with the Login cipher username", async () => {
      const emailField = buildTargetedField({
        opid: "targeted_field_0_email",
        type: "email",
        fieldQualifier: AutofillTargetingRuleTypes.email,
        formCategory: FormPurposeCategories.AccountLogin,
      });
      const options = createGenerateFillScriptOptionsMock();
      options.cipher.type = CipherType.Login;
      options.cipher.login = mock<LoginView>({ username: "m.moss@example.com", uris: [] });
      jest.spyOn(AutofillService, "fillByOpid");

      await autofillService["generateTargetedFillScript"](
        buildTargetedPageDetails([emailField]),
        options,
      );

      expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
        expect.anything(),
        emailField,
        "m.moss@example.com",
      );
    });

    it("fills a phone-only account-login form's phone field with the Login cipher username", async () => {
      const phoneField = buildTargetedField({
        opid: "targeted_field_0_phone",
        type: "tel",
        fieldQualifier: AutofillTargetingRuleTypes.phone,
        formCategory: FormPurposeCategories.AccountLogin,
      });
      const options = createGenerateFillScriptOptionsMock();
      options.cipher.type = CipherType.Login;
      options.cipher.login = mock<LoginView>({ username: "0118 999 881 999 119 7253", uris: [] });
      jest.spyOn(AutofillService, "fillByOpid");

      await autofillService["generateTargetedFillScript"](
        buildTargetedPageDetails([phoneField]),
        options,
      );

      expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
        expect.anything(),
        phoneField,
        "0118 999 881 999 119 7253",
      );
    });

    it("prefers the username field over email/phone when multiple identifier fields are present in a login form", async () => {
      const usernameField = buildTargetedField({
        opid: "targeted_field_0_username",
        fieldQualifier: AutofillTargetingRuleTypes.username,
        formCategory: FormPurposeCategories.AccountLogin,
      });
      const emailField = buildTargetedField({
        opid: "targeted_field_1_email",
        type: "email",
        fieldQualifier: AutofillTargetingRuleTypes.email,
        formCategory: FormPurposeCategories.AccountLogin,
      });
      const phoneField = buildTargetedField({
        opid: "targeted_field_2_phone",
        type: "tel",
        fieldQualifier: AutofillTargetingRuleTypes.phone,
        formCategory: FormPurposeCategories.AccountLogin,
      });
      const options = createGenerateFillScriptOptionsMock();
      options.cipher.type = CipherType.Login;
      options.cipher.login = mock<LoginView>({ username: "dreynholm", uris: [] });
      jest.spyOn(AutofillService, "fillByOpid");

      await autofillService["generateTargetedFillScript"](
        buildTargetedPageDetails([usernameField, emailField, phoneField]),
        options,
      );

      expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
        expect.anything(),
        usernameField,
        "dreynholm",
      );
      expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
        expect.anything(),
        emailField,
        expect.anything(),
      );
      expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
        expect.anything(),
        phoneField,
        expect.anything(),
      );
    });

    it("does not collapse identifier fields for an Identity cipher (email/phone map to their identity values)", async () => {
      const emailField = buildTargetedField({
        opid: "targeted_field_0_email",
        type: "email",
        fieldQualifier: AutofillTargetingRuleTypes.email,
        formCategory: FormPurposeCategories.AccountLogin,
      });
      const phoneField = buildTargetedField({
        opid: "targeted_field_1_phone",
        type: "tel",
        fieldQualifier: AutofillTargetingRuleTypes.phone,
        formCategory: FormPurposeCategories.AccountLogin,
      });
      const options = createGenerateFillScriptOptionsMock();
      options.cipher.type = CipherType.Identity;
      options.cipher.identity = mock<IdentityView>({
        email: "r.trenneman@example.com",
        phone: "55 55 5555 5555",
      });
      jest.spyOn(AutofillService, "fillByOpid");

      await autofillService["generateTargetedFillScript"](
        buildTargetedPageDetails([emailField, phoneField]),
        options,
      );

      expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
        expect.anything(),
        emailField,
        "r.trenneman@example.com",
      );
      expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
        expect.anything(),
        phoneField,
        "55 55 5555 5555",
      );
    });

    it("does not route the Login cipher username to email/phone fields outside an account-login form", async () => {
      const emailField = buildTargetedField({
        opid: "targeted_field_0_email",
        type: "email",
        fieldQualifier: AutofillTargetingRuleTypes.email,
        formCategory: FormPurposeCategories.AccountCreation,
      });
      const options = createGenerateFillScriptOptionsMock();
      options.cipher.type = CipherType.Login;
      options.cipher.login = mock<LoginView>({ username: "j.barber@example.com", uris: [] });

      const result = await autofillService["generateTargetedFillScript"](
        buildTargetedPageDetails([emailField]),
        options,
      );

      expect(result).toBeNull();
    });

    describe("cross-origin iframe (VULN-752)", () => {
      it("flags the fill script when the frame is untrusted", async () => {
        const usernameField = buildTargetedField({
          opid: "targeted_field_0_username",
          fieldQualifier: AutofillTargetingRuleTypes.username,
          formCategory: FormPurposeCategories.AccountLogin,
        });
        const options = createGenerateFillScriptOptionsMock();
        options.cipher.type = CipherType.Login;
        options.cipher.login = mock<LoginView>({ username: "victim", uris: [] });
        jest.spyOn(autofillService as any, "inUntrustedIframe").mockResolvedValueOnce(true);

        const result = await autofillService["generateTargetedFillScript"](
          buildTargetedPageDetails([usernameField]),
          options,
        );

        expect(result?.untrustedIframe).toBe(true);
      });

      it("skips the iframe check for non-Login ciphers", async () => {
        const cardholderField = buildTargetedField({
          opid: "targeted_field_0_cardholderName",
          fieldQualifier: AutofillTargetingRuleTypes.cardholderName,
        });
        const options = createGenerateFillScriptOptionsMock();
        options.cipher.type = CipherType.Card;
        options.cipher.card = mock<CardView>({ cardholderName: "M. Moss" });
        jest.spyOn(autofillService as any, "inUntrustedIframe");

        await autofillService["generateTargetedFillScript"](
          buildTargetedPageDetails([cardholderField]),
          options,
        );

        expect(autofillService["inUntrustedIframe"]).not.toHaveBeenCalled();
      });

      it("skips the iframe check for the transient generated-password cipher", async () => {
        const newPasswordField = buildTargetedField({
          opid: "targeted_field_0_newPassword",
          type: "password",
          fieldQualifier: AutofillTargetingRuleTypes.newPassword,
        });
        const options = createGenerateFillScriptOptionsMock();
        options.cipher.type = CipherType.Login;
        options.cipher.id = "";
        options.cipher.login = mock<LoginView>({ password: "generated-pass", uris: [] });
        options.inlineMenuFillType = InlineMenuFillTypes.PasswordGeneration;
        jest.spyOn(autofillService as any, "inUntrustedIframe");

        await autofillService["generateTargetedFillScript"](
          buildTargetedPageDetails([newPasswordField]),
          options,
        );

        expect(autofillService["inUntrustedIframe"]).not.toHaveBeenCalled();
      });

      it("still runs the iframe check when a saved cipher is filled into a targeted newPassword field", async () => {
        // A saved cipher can be selected while a targeted newPassword field is focused,
        // producing PasswordGeneration inlineMenuFillType with a real (id-bearing) cipher.
        const newPasswordField = buildTargetedField({
          opid: "targeted_field_0_newPassword",
          type: "password",
          fieldQualifier: AutofillTargetingRuleTypes.newPassword,
        });
        const options = createGenerateFillScriptOptionsMock();
        options.cipher.type = CipherType.Login;
        options.cipher.id = "saved-cipher-id";
        options.cipher.login = mock<LoginView>({ password: "stored-pass", uris: [] });
        options.inlineMenuFillType = InlineMenuFillTypes.PasswordGeneration;
        jest.spyOn(autofillService as any, "inUntrustedIframe").mockResolvedValueOnce(true);

        const result = await autofillService["generateTargetedFillScript"](
          buildTargetedPageDetails([newPasswordField]),
          options,
        );

        expect(autofillService["inUntrustedIframe"]).toHaveBeenCalled();
        expect(result?.untrustedIframe).toBe(true);
      });
    });

    describe("one-time code fields", () => {
      it("distributes one character per input when the field count matches the code length", async () => {
        // Multi-input OTP forms accept one digit per box. Filling every box with the
        // full code would overflow each input's maxLength and leave the form invalid.
        const otpFields = Array.from({ length: 6 }, (_, i) =>
          buildTargetedField({
            opid: `targeted_field_0_oneTimeCode_${i}`,
            fieldQualifier: AutofillTargetingRuleTypes.oneTimeCode,
            formCategory: FormPurposeCategories.AccountLogin,
          }),
        );
        const options = createGenerateFillScriptOptionsMock();
        options.cipher.type = CipherType.Login;
        options.cipher.login = mock<LoginView>({ totp: "totp-seed", uris: [] });
        options.inlineMenuFillType = CipherType.Login;
        options.allowTotpAutofill = true;
        options.canAccessTotp = true;
        totpService.getCode$.mockReturnValue(of({ code: "246810", period: 30 }));
        jest.spyOn(AutofillService, "fillByOpid");

        const result = await autofillService["generateTargetedFillScript"](
          buildTargetedPageDetails(otpFields),
          options,
        );

        expect(result).not.toBeNull();
        otpFields.forEach((field, i) => {
          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            expect.anything(),
            field,
            "246810".charAt(i),
          );
        });
      });

      it("fills every input with the full code when the field count does not match the code length", async () => {
        // A single standalone OTP input (or any other count mismatch) receives the
        // whole code — the distribution semantics only kick in for exact matches.
        const otpField = buildTargetedField({
          opid: "targeted_field_0_oneTimeCode_0",
          fieldQualifier: AutofillTargetingRuleTypes.oneTimeCode,
          formCategory: FormPurposeCategories.AccountLogin,
        });
        const options = createGenerateFillScriptOptionsMock();
        options.cipher.type = CipherType.Login;
        options.cipher.login = mock<LoginView>({ totp: "totp-seed", uris: [] });
        options.inlineMenuFillType = CipherType.Login;
        options.allowTotpAutofill = true;
        options.canAccessTotp = true;
        totpService.getCode$.mockReturnValue(of({ code: "246810", period: 30 }));
        jest.spyOn(AutofillService, "fillByOpid");

        const result = await autofillService["generateTargetedFillScript"](
          buildTargetedPageDetails([otpField]),
          options,
        );

        expect(result).not.toBeNull();
        expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
          expect.anything(),
          otpField,
          "246810",
        );
      });

      it("does not call the TOTP service when the cipher has no totp seed", async () => {
        const otpField = buildTargetedField({
          opid: "targeted_field_0_oneTimeCode_0",
          fieldQualifier: AutofillTargetingRuleTypes.oneTimeCode,
          formCategory: FormPurposeCategories.AccountLogin,
        });
        const options = createGenerateFillScriptOptionsMock();
        options.cipher.type = CipherType.Login;
        options.cipher.login = mock<LoginView>({ totp: undefined, uris: [] });
        options.inlineMenuFillType = CipherType.Login;
        options.allowTotpAutofill = true;
        options.canAccessTotp = true;
        jest.spyOn(AutofillService, "fillByOpid");

        const result = await autofillService["generateTargetedFillScript"](
          buildTargetedPageDetails([otpField]),
          options,
        );

        expect(totpService.getCode$).not.toHaveBeenCalled();
        expect(AutofillService.fillByOpid).not.toHaveBeenCalled();
        expect(result).toBeNull();
      });
    });
  });

  describe("generateLoginFillScript", () => {
    let fillScript: AutofillScript;
    let pageDetails: AutofillPageDetails;
    let filledFields: { [id: string]: AutofillField };
    let options: GenerateFillScriptOptions;
    let defaultLoginUriView: LoginUriView;

    beforeEach(() => {
      fillScript = createAutofillScriptMock();
      pageDetails = createAutofillPageDetailsMock();
      filledFields = {
        "username-field": createAutofillFieldMock({
          opid: "username-field",
          form: "validFormId",
          elementNumber: 1,
        }),
        "password-field": createAutofillFieldMock({
          opid: "password-field",
          form: "validFormId",
          elementNumber: 2,
        }),
        "totp-field": createAutofillFieldMock({
          opid: "totp-field",
          form: "validFormId",
          elementNumber: 3,
        }),
      };
      defaultLoginUriView = mock<LoginUriView>({
        uri: "https://www.example.com",
        match: UriMatchStrategy.Domain,
      });
      options = createGenerateFillScriptOptionsMock();
      options.cipher.login = mock<LoginView>({
        uris: [defaultLoginUriView],
      });
      options.cipher.login.matchesUri = jest.fn().mockReturnValue(true);
    });

    it("returns null if the cipher does not have login data", async () => {
      options.cipher.login = undefined;
      jest.spyOn(autofillService as any, "inUntrustedIframe");
      jest.spyOn(AutofillService, "loadPasswordFields");
      jest.spyOn(autofillService as any, "findUsernameField");
      jest.spyOn(qualification, "fieldContainsKeyword");
      jest.spyOn(AutofillService, "fillByOpid");
      jest.spyOn(AutofillService, "setFillScriptForFocus");

      const value = await autofillService["generateLoginFillScript"](
        fillScript,
        pageDetails,
        filledFields,
        options,
      );

      expect(autofillService["inUntrustedIframe"]).not.toHaveBeenCalled();
      expect(AutofillService.loadPasswordFields).not.toHaveBeenCalled();
      expect(autofillService["findUsernameField"]).not.toHaveBeenCalled();
      expect(qualification.fieldContainsKeyword).not.toHaveBeenCalled();
      expect(AutofillService.fillByOpid).not.toHaveBeenCalled();
      expect(AutofillService.setFillScriptForFocus).not.toHaveBeenCalled();
      expect(value).toBeNull();
    });

    it("sets whether the fill requires insecure page confirmation within the fill script", async () => {
      jest
        .spyOn(autofillService as any, "requiresInsecurePageConfirmation")
        .mockResolvedValue(true);

      const value = await autofillService["generateLoginFillScript"](
        fillScript,
        pageDetails,
        filledFields,
        options,
      );

      expect(autofillService["requiresInsecurePageConfirmation"]).toHaveBeenCalledWith(
        pageDetails.url,
        options,
      );
      expect(value.requiresInsecurePageConfirmation).toBe(true);
    });

    describe("given a valid set of page details and autofill options", () => {
      let usernameField: AutofillField;
      let usernameFieldView: FieldView;
      let passwordField: AutofillField;
      let passwordFieldView: FieldView;
      let totpField: AutofillField;
      let totpFieldView: FieldView;

      beforeEach(() => {
        usernameField = createAutofillFieldMock({
          opid: "username",
          form: "validFormId",
          elementNumber: 1,
        });
        usernameFieldView = mock<FieldView>({
          name: "username",
        });
        passwordField = createAutofillFieldMock({
          opid: "password",
          type: "password",
          form: "validFormId",
          elementNumber: 2,
        });
        passwordFieldView = mock<FieldView>({
          name: "password",
        });
        totpField = createAutofillFieldMock({
          opid: "totp",
          type: "text",
          form: "validFormId",
          htmlName: "totpcode",
          elementNumber: 3,
        });
        totpFieldView = mock<FieldView>({
          name: "totp",
        });
        pageDetails.fields = [usernameField, passwordField, totpField];
        options.cipher.fields = [usernameFieldView, passwordFieldView, totpFieldView];
        options.cipher.login.matchesUri = jest.fn().mockReturnValue(true);
        options.cipher.login.username = "username";
        options.cipher.login.password = "password";
        options.cipher.login.totp = "totp";
        options.canAccessTotp = true;
      });

      it("attempts to load the password fields from hidden and read only elements if no visible password fields are found within the page details", async () => {
        pageDetails.fields = [
          createAutofillFieldMock({
            opid: "password-field",
            type: "password",
            viewable: true,
            readonly: true,
          }),
        ];
        jest.spyOn(AutofillService, "loadPasswordFields");

        await autofillService["generateLoginFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(AutofillService.loadPasswordFields).toHaveBeenCalledTimes(1);
        expect(AutofillService.loadPasswordFields).toHaveBeenCalledWith(
          pageDetails,
          false,
          false,
          options.onlyEmptyFields,
          options.fillNewPassword,
          options.inlineMenuFillType,
        );
      });

      describe("given a valid list of forms within the passed page details", () => {
        beforeEach(() => {
          usernameField.viewable = false;
          usernameField.readonly = true;
          totpField.viewable = false;
          totpField.readonly = true;
          jest.spyOn(autofillService as any, "findUsernameField");
          jest.spyOn(autofillService as any, "findTotpField");
        });

        it("will attempt to find a username field from visible fields", async () => {
          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(autofillService["findUsernameField"]).toHaveBeenCalledTimes(1);
          expect(autofillService["findUsernameField"]).toHaveBeenCalledWith(
            pageDetails,
            passwordField,
            false,
            false,
            false,
          );
        });

        it("will attempt to find a totp field from visible fields", async () => {
          options.allowTotpAutofill = true;
          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(autofillService["findTotpField"]).toHaveBeenCalledTimes(1);
          expect(autofillService["findTotpField"]).toHaveBeenCalledWith(
            pageDetails,
            passwordField,
            false,
            false,
            false,
          );
        });

        it("will not attempt to find a totp field from hidden fields if the passed options do not allow for TOTP values to be filled", async () => {
          options.allowTotpAutofill = false;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(autofillService["findTotpField"]).not.toHaveBeenCalled();
        });
      });

      describe("given a list of fields without forms within the passed page details", () => {
        beforeEach(() => {
          pageDetails.forms = undefined;
          jest.spyOn(autofillService as any, "findUsernameField");
          jest.spyOn(autofillService as any, "findTotpField");
        });

        it("will attempt to match a password field that does not contain a form to a username field", async () => {
          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(autofillService["findUsernameField"]).toHaveBeenCalledTimes(1);
          expect(autofillService["findUsernameField"]).toHaveBeenCalledWith(
            pageDetails,
            passwordField,
            false,
            false,
            true,
          );
        });

        it("will not attempt to match a password field that does not contain a form to a username field that is not visible", async () => {
          usernameField.viewable = false;
          usernameField.readonly = true;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(autofillService["findUsernameField"]).toHaveBeenCalledTimes(1);
          expect(autofillService["findUsernameField"]).toHaveBeenCalledWith(
            pageDetails,
            passwordField,
            false,
            false,
            true,
          );
        });

        it("will attempt to match a password field that does not contain a form to a TOTP field", async () => {
          options.allowTotpAutofill = true;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(autofillService["findTotpField"]).toHaveBeenCalledTimes(1);
          expect(autofillService["findTotpField"]).toHaveBeenCalledWith(
            pageDetails,
            passwordField,
            false,
            false,
            true,
          );
        });

        it("will not attempt to match a password field that does not contain a form to a TOTP field that is not visible", async () => {
          options.allowTotpAutofill = true;
          totpField.viewable = false;
          totpField.readonly = true;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(autofillService["findTotpField"]).toHaveBeenCalledTimes(1);
          expect(autofillService["findTotpField"]).toHaveBeenNthCalledWith(
            1,
            pageDetails,
            passwordField,
            false,
            false,
            true,
          );
        });
      });

      describe("given password generation with inlineMenuFillType", () => {
        beforeEach(() => {
          pageDetails.forms = undefined;
          pageDetails.fields = []; // Clear fields to start fresh
          options.inlineMenuFillType = InlineMenuFillTypes.PasswordGeneration;
          options.canAccessTotp = false; // Disable TOTP for these tests
        });

        it("includes all password fields from the same form when filling with password generation", async () => {
          const newPasswordField = createAutofillFieldMock({
            opid: "new-password",
            type: "password",
            form: "validFormId",
            elementNumber: 2,
          });
          const confirmPasswordField = createAutofillFieldMock({
            opid: "confirm-password",
            type: "password",
            form: "validFormId",
            elementNumber: 3,
          });
          pageDetails.fields.push(newPasswordField, confirmPasswordField);
          options.focusedFieldOpid = newPasswordField.opid;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(filledFields[newPasswordField.opid]).toBeDefined();
          expect(filledFields[confirmPasswordField.opid]).toBeDefined();
        });

        it("finds username field for the first password field when generating passwords", async () => {
          const newPasswordField = createAutofillFieldMock({
            opid: "new-password",
            type: "password",
            form: "validFormId",
            elementNumber: 2,
          });
          pageDetails.fields.push(newPasswordField);
          options.focusedFieldOpid = newPasswordField.opid;
          jest.spyOn(autofillService as any, "findUsernameField");

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(autofillService["findUsernameField"]).toHaveBeenCalledWith(
            pageDetails,
            expect.objectContaining({ opid: newPasswordField.opid }),
            false,
            false,
            true,
          );
        });

        it("does not include password fields from different forms", async () => {
          const formAPasswordField = createAutofillFieldMock({
            opid: "form-a-password",
            type: "password",
            form: "formA",
            elementNumber: 1,
          });
          const formBPasswordField = createAutofillFieldMock({
            opid: "form-b-password",
            type: "password",
            form: "formB",
            elementNumber: 2,
          });
          pageDetails.fields = [formAPasswordField, formBPasswordField];
          options.focusedFieldOpid = formAPasswordField.opid;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(filledFields[formAPasswordField.opid]).toBeDefined();
          expect(filledFields[formBPasswordField.opid]).toBeUndefined();
        });
      });

      describe("given current password update with inlineMenuFillType", () => {
        beforeEach(() => {
          pageDetails.forms = undefined;
          pageDetails.fields = []; // Clear fields to start fresh
          options.inlineMenuFillType = InlineMenuFillTypes.CurrentPasswordUpdate;
          options.canAccessTotp = false; // Disable TOTP for these tests
        });

        it("includes all password fields from the same form when updating current password", async () => {
          const currentPasswordField = createAutofillFieldMock({
            opid: "current-password",
            type: "password",
            form: "validFormId",
            elementNumber: 1,
          });
          const newPasswordField = createAutofillFieldMock({
            opid: "new-password",
            type: "password",
            form: "validFormId",
            elementNumber: 2,
          });
          const confirmPasswordField = createAutofillFieldMock({
            opid: "confirm-password",
            type: "password",
            form: "validFormId",
            elementNumber: 3,
          });
          pageDetails.fields.push(currentPasswordField, newPasswordField, confirmPasswordField);
          options.focusedFieldOpid = currentPasswordField.opid;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(filledFields[currentPasswordField.opid]).toBeDefined();
          expect(filledFields[newPasswordField.opid]).toBeDefined();
          expect(filledFields[confirmPasswordField.opid]).toBeDefined();
        });

        it("includes all password fields from the same form without TOTP", async () => {
          const currentPasswordField = createAutofillFieldMock({
            opid: "current-password",
            type: "password",
            form: "validFormId",
            elementNumber: 1,
          });
          const newPasswordField = createAutofillFieldMock({
            opid: "new-password",
            type: "password",
            form: "validFormId",
            elementNumber: 2,
          });
          pageDetails.fields.push(currentPasswordField, newPasswordField);
          options.focusedFieldOpid = currentPasswordField.opid;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(filledFields[currentPasswordField.opid]).toBeDefined();
          expect(filledFields[newPasswordField.opid]).toBeDefined();
        });

        it("does not include password fields from different forms during password update", async () => {
          const formAPasswordField = createAutofillFieldMock({
            opid: "form-a-password",
            type: "password",
            form: "formA",
            elementNumber: 1,
          });
          const formBPasswordField = createAutofillFieldMock({
            opid: "form-b-password",
            type: "password",
            form: "formB",
            elementNumber: 2,
          });
          pageDetails.fields = [formAPasswordField, formBPasswordField];
          options.focusedFieldOpid = formAPasswordField.opid;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(filledFields[formAPasswordField.opid]).toBeDefined();
          expect(filledFields[formBPasswordField.opid]).toBeUndefined();
        });
      });

      describe("given a set of page details that does not contain a password field", () => {
        let emailField: AutofillField;
        let emailFieldView: FieldView;
        let telephoneField: AutofillField;
        let telephoneFieldView: FieldView;
        let totpField: AutofillField;
        let totpFieldView: FieldView;
        let nonViewableField: AutofillField;
        let nonViewableFieldView: FieldView;

        beforeEach(() => {
          usernameField.htmlName = "username";
          emailField = createAutofillFieldMock({
            opid: "email",
            type: "email",
            form: "validFormId",
            elementNumber: 2,
          });
          emailFieldView = mock<FieldView>({
            name: "email",
          });
          telephoneField = createAutofillFieldMock({
            opid: "telephone",
            type: "tel",
            form: "validFormId",
            elementNumber: 3,
          });
          telephoneFieldView = mock<FieldView>({
            name: "telephone",
          });
          totpField = createAutofillFieldMock({
            opid: "totp",
            type: "text",
            form: "validFormId",
            htmlName: "totpcode",
            elementNumber: 4,
          });
          totpFieldView = mock<FieldView>({
            name: "totp",
          });
          nonViewableField = createAutofillFieldMock({
            opid: "non-viewable",
            form: "validFormId",
            viewable: false,
            elementNumber: 4,
          });
          nonViewableFieldView = mock<FieldView>({
            name: "non-viewable",
          });
          pageDetails.fields = [
            usernameField,
            emailField,
            telephoneField,
            totpField,
            nonViewableField,
          ];
          options.cipher.fields = [
            usernameFieldView,
            emailFieldView,
            telephoneFieldView,
            totpFieldView,
            nonViewableFieldView,
          ];
          jest.spyOn(qualification, "fieldContainsKeyword");
          jest.spyOn(AutofillService, "fillByOpid");
        });

        it("will attempt to keyword match a username to a viewable text, email or tel field if no password fields are found and the username fill is not being skipped", async () => {
          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(qualification.fieldContainsKeyword).toHaveBeenCalledWith(
            usernameField,
            AutoFillConstants.UsernameFieldNames,
          );
          expect(qualification.fieldContainsKeyword).toHaveBeenCalledWith(
            emailField,
            AutoFillConstants.UsernameFieldNames,
          );
          expect(qualification.fieldContainsKeyword).toHaveBeenCalledWith(
            telephoneField,
            AutoFillConstants.UsernameFieldNames,
          );
          expect(qualification.fieldContainsKeyword).toHaveBeenCalledWith(
            totpField,
            AutoFillConstants.UsernameFieldNames,
          );
          expect(qualification.fieldContainsKeyword).not.toHaveBeenCalledWith(
            nonViewableField,
            AutoFillConstants.UsernameFieldNames,
          );
          expect(AutofillService.fillByOpid).toHaveBeenCalledTimes(2);
          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            usernameField,
            options.cipher.login.username,
          );
          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            emailField,
            options.cipher.login.username,
          );
        });

        it("will not attempt to keyword match a username if the username fill is being skipped", async () => {
          options.skipUsernameOnlyFill = true;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(qualification.fieldContainsKeyword).not.toHaveBeenCalledWith(
            expect.anything(),
            AutoFillConstants.UsernameFieldNames,
          );
        });

        it("will not fill a candidate username field that carries a non-login signal on its parent form", async () => {
          pageDetails.forms = {
            validFormId: createAutofillFormMock({
              opid: "validFormId",
              htmlID: "newsletter-signup",
            }),
          };

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
            fillScript,
            usernameField,
            options.cipher.login.username,
          );
          expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
            fillScript,
            emailField,
            options.cipher.login.username,
          );
        });

        it("will not fill a candidate username field when a same-form sibling carries a non-login signal", async () => {
          const newsletterCheckbox = createAutofillFieldMock({
            opid: "newsletter-optin",
            type: "checkbox",
            form: "validFormId",
            htmlName: "newsletter",
            elementNumber: 5,
          });
          pageDetails.fields = [
            usernameField,
            emailField,
            telephoneField,
            totpField,
            nonViewableField,
            newsletterCheckbox,
          ];

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
            fillScript,
            usernameField,
            options.cipher.login.username,
          );
          expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
            fillScript,
            emailField,
            options.cipher.login.username,
          );
        });

        it("will attempt to keyword match a totp field if totp autofill is allowed", async () => {
          options.allowTotpAutofill = true;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(qualification.fieldContainsKeyword).toHaveBeenCalledWith(
            expect.anything(),
            AutoFillConstants.TotpFieldNames,
          );
        });

        it("will not attempt to keyword match a totp field if totp autofill is not allowed", async () => {
          options.allowTotpAutofill = false;
          jest.spyOn(autofillService as any, "findMatchingFieldIndex");

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(autofillService["findMatchingFieldIndex"]).not.toHaveBeenCalledWith(
            expect.anything(),
            AutoFillConstants.TotpFieldNames,
          );
        });

        it("classifies a field matching TotpFieldNames as TOTP", async () => {
          const totpCode = "123456";
          options.allowTotpAutofill = true;
          totpService.getCode$.mockReturnValue(of({ code: totpCode, period: 30 }));
          const totpField = createAutofillFieldMock({
            opid: "reliable-totp",
            type: "text",
            form: "validFormId",
            htmlName: AutoFillConstants.TotpFieldNames[0],
            elementNumber: 5,
          });
          pageDetails.fields = [totpField];

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(fillScript, totpField, totpCode);
        });

        it("classifies a field matching AmbiguousTotpFieldNames as username when it also matches username signals", async () => {
          options.allowTotpAutofill = true;
          // Simulates a username field whose label-left was contaminated with an
          // ambiguous TOTP keyword.
          const ambiguousField = createAutofillFieldMock({
            opid: "ambiguous-totp",
            type: "text",
            form: "validFormId",
            htmlName: "username",
            htmlID: AutoFillConstants.AmbiguousTotpFieldNames[0],
            "label-left": AutoFillConstants.AmbiguousTotpFieldNames[0],
            elementNumber: 5,
          });
          pageDetails.fields = [ambiguousField];

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledTimes(1);
          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            ambiguousField,
            options.cipher.login.username,
          );
        });

        it("classifies a field matching only AmbiguousTotpFieldNames as TOTP when there are no username signals", async () => {
          const totpCode = "123456";
          options.allowTotpAutofill = true;
          totpService.getCode$.mockReturnValue(of({ code: totpCode, period: 30 }));
          const ambiguousField = createAutofillFieldMock({
            opid: "ambiguous-totp-only",
            type: "text",
            form: "validFormId",
            htmlName: AutoFillConstants.AmbiguousTotpFieldNames[0],
            htmlID: AutoFillConstants.AmbiguousTotpFieldNames[0],
            elementNumber: 5,
          });
          pageDetails.fields = [ambiguousField];

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            ambiguousField,
            totpCode,
          );
        });

        it("classifies a field matching TotpFieldNames as TOTP even when it also matches username signals", async () => {
          const totpCode = "123456";
          options.allowTotpAutofill = true;
          totpService.getCode$.mockReturnValue(of({ code: totpCode, period: 30 }));
          const field = createAutofillFieldMock({
            opid: "reliable-totp-with-username-signal",
            type: "text",
            form: "validFormId",
            htmlName: AutoFillConstants.TotpFieldNames[0],
            "label-left": "username",
            elementNumber: 5,
          });
          pageDetails.fields = [field];

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(fillScript, field, totpCode);
          expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
            fillScript,
            field,
            options.cipher.login.username,
          );
        });

        it("classifies a field as TOTP when a TOTP abbreviation is a whole token and the only username signal is ambiguous", async () => {
          const totpCode = "123456";
          options.allowTotpAutofill = true;
          totpService.getCode$.mockReturnValue(of({ code: totpCode, period: 30 }));
          const emailField = createAutofillFieldMock({
            opid: "__0",
            type: "email",
            form: "validFormId",
            htmlID: "login-email-input",
            htmlName: "email",
            autoCompleteType: "email",
            elementNumber: 0,
          });
          const twoFactorField = createAutofillFieldMock({
            opid: "__2",
            type: "text",
            form: "validFormId",
            htmlID: "login-2fa-input",
            htmlName: "2fa",
            title: "",
            placeholder: "",
            autoCompleteType: "off",
            elementNumber: 2,
          });
          pageDetails.fields = [emailField, twoFactorField];

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            emailField,
            options.cipher.login.username,
          );
          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            twoFactorField,
            totpCode,
          );
          expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
            fillScript,
            twoFactorField,
            options.cipher.login.username,
          );
        });

        it("classifies a field as TOTP when an ambiguous username keyword is a whole token and a TOTP abbreviation is a whole token", async () => {
          const totpCode = "123456";
          options.allowTotpAutofill = true;
          totpService.getCode$.mockReturnValue(of({ code: totpCode, period: 30 }));
          const field = createAutofillFieldMock({
            opid: "login-name-2fa-label",
            type: "text",
            form: "validFormId",
            htmlID: "login",
            htmlName: "login",
            "label-left": "2FA",
            elementNumber: 5,
          });
          pageDetails.fields = [field];

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledTimes(1);
          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(fillScript, field, totpCode);
        });

        it.each([
          {
            scenario: "an unambiguous username keyword outranks a whole-token TOTP abbreviation",
            attributes: { htmlID: "username", htmlName: "username", "label-left": "2fa" },
          },
          {
            scenario: "an ambiguous username keyword outranks ambiguous TOTP substrings",
            attributes: { htmlID: "logincodeinput", htmlName: "logincodeinput" },
          },
          {
            scenario:
              "a whole-token `code` stays ambiguous and loses to an ambiguous username keyword",
            attributes: { htmlID: "login-code", htmlName: "code" },
          },
          {
            scenario: "a TOTP abbreviation within a larger token stays ambiguous",
            attributes: { htmlID: "loginotpinput", htmlName: "loginotpinput" },
          },
        ])("classifies a field as username when $scenario", async ({ attributes }) => {
          options.allowTotpAutofill = true;
          const field = createAutofillFieldMock({
            opid: "username-classified-field",
            type: "text",
            form: "validFormId",
            elementNumber: 5,
            ...attributes,
          });
          pageDetails.fields = [field];

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledTimes(1);
          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            field,
            options.cipher.login.username,
          );
        });

        it("classifies a field with autocomplete=one-time-code as TOTP", async () => {
          const totpCode = "123456";
          options.allowTotpAutofill = true;
          totpService.getCode$.mockReturnValue(of({ code: totpCode, period: 30 }));
          const field = createAutofillFieldMock({
            opid: "otp-autocomplete",
            type: "text",
            form: "validFormId",
            autoCompleteType: "one-time-code",
            elementNumber: 5,
          });
          pageDetails.fields = [field];

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(fillScript, field, totpCode);
        });
      });

      it("returns a value indicating if the page url is in an untrusted iframe", async () => {
        jest.spyOn(autofillService as any, "inUntrustedIframe").mockReturnValueOnce(true);

        const value = await autofillService["generateLoginFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.untrustedIframe).toBe(true);
      });

      it("returns a fill script used to autofill a login item", async () => {
        jest.spyOn(autofillService as any, "inUntrustedIframe");
        jest.spyOn(AutofillService, "loadPasswordFields");
        jest.spyOn(autofillService as any, "findUsernameField");
        jest.spyOn(AutofillService, "fillByOpid");
        jest.spyOn(AutofillService, "setFillScriptForFocus");

        const value = await autofillService["generateLoginFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(autofillService["inUntrustedIframe"]).toHaveBeenCalledWith(pageDetails.url, options);
        expect(AutofillService.loadPasswordFields).toHaveBeenCalledWith(
          pageDetails,
          false,
          false,
          options.onlyEmptyFields,
          options.fillNewPassword,
          options.inlineMenuFillType,
        );
        expect(autofillService["findUsernameField"]).toHaveBeenCalledWith(
          pageDetails,
          passwordField,
          false,
          false,
          false,
        );
        expect(AutofillService.fillByOpid).toHaveBeenCalledTimes(2);
        expect(AutofillService.fillByOpid).toHaveBeenNthCalledWith(
          1,
          fillScript,
          usernameField,
          options.cipher.login.username,
        );
        expect(AutofillService.fillByOpid).toHaveBeenNthCalledWith(
          2,
          fillScript,
          passwordField,
          options.cipher.login.password,
        );
        expect(AutofillService.setFillScriptForFocus).toHaveBeenCalledWith(
          filledFields,
          fillScript,
        );
        expect(value).toStrictEqual({
          autosubmit: null,
          itemType: "",
          properties: { delay_between_operations: 20 },
          requiresInsecurePageConfirmation: false,
          script: [
            ["click_on_opid", "default-field"],
            ["focus_by_opid", "default-field"],
            ["fill_by_opid", "default-field", "default"],
            ["click_on_opid", "username"],
            ["focus_by_opid", "username"],
            ["fill_by_opid", "username", "username"],
            ["click_on_opid", "password"],
            ["focus_by_opid", "password"],
            ["fill_by_opid", "password", "password"],
            ["focus_by_opid", "password"],
          ],
          untrustedIframe: false,
        });
      });

      describe("given a focused username field", () => {
        let focusedField: AutofillField;
        let passwordField: AutofillField;

        beforeEach(() => {
          focusedField = createAutofillFieldMock({
            opid: "focused-username",
            type: "text",
            form: "form1",
            elementNumber: 1,
          });
          passwordField = createAutofillFieldMock({
            opid: "password",
            type: "password",
            form: "form1",
            elementNumber: 2,
          });
          pageDetails.forms = {
            form1: createAutofillFormMock({ opid: "form1" }),
          };
          options.focusedFieldOpid = "focused-username";
          jest.spyOn(autofillService as any, "inUntrustedIframe").mockResolvedValue(false);
          jest.spyOn(AutofillService, "fillByOpid");
        });

        it("will return early when no matching password is found and set autosubmit if enabled", async () => {
          pageDetails.fields = [focusedField];
          options.autoSubmitLogin = true;

          const value = await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledTimes(1);
          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            focusedField,
            options.cipher.login.username,
          );
          expect(value.autosubmit).toEqual(["form1"]);
        });

        it("marks formless autosubmit when the focused username field has no enclosing form", async () => {
          focusedField.form = null;
          pageDetails.fields = [focusedField];
          pageDetails.forms = {};
          options.autoSubmitLogin = true;

          const value = await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(value.autosubmit).toEqual([null]);
        });

        it("will prioritize focused field and skip passwords in different forms", async () => {
          const otherUsername = createAutofillFieldMock({
            opid: "other-username",
            type: "text",
            form: "form1",
            elementNumber: 2,
          });
          const passwordDifferentForm = createAutofillFieldMock({
            opid: "password-different",
            type: "password",
            form: "form2",
            elementNumber: 1,
          });
          pageDetails.fields = [focusedField, otherUsername, passwordField, passwordDifferentForm];
          pageDetails.forms.form2 = createAutofillFormMock({ opid: "form2" });

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            focusedField,
            options.cipher.login.username,
          );
          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            passwordField,
            options.cipher.login.password,
          );
          expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
            fillScript,
            otherUsername,
            expect.anything(),
          );
          expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
            fillScript,
            passwordDifferentForm,
            expect.anything(),
          );
        });

        it("will not fill focused field if already in filledFields", async () => {
          pageDetails.fields = [focusedField, passwordField];
          filledFields[focusedField.opid] = focusedField;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
            fillScript,
            focusedField,
            expect.anything(),
          );
          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            passwordField,
            options.cipher.login.password,
          );
        });

        it.each([
          ["email", "email"],
          ["tel", "tel"],
        ])("will treat focused %s field as username field", async (type, opid) => {
          const focusedTypedField = createAutofillFieldMock({
            opid: `focused-${opid}`,
            type: type as "email" | "tel",
            form: "form1",
            elementNumber: 1,
          });
          pageDetails.fields = [focusedTypedField, passwordField];
          options.focusedFieldOpid = `focused-${opid}`;

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            focusedTypedField,
            options.cipher.login.username,
          );
        });
      });

      describe("given a focused password-like field with no form", () => {
        // Mirrors Gmail's password step with "Show password" checked: the
        // input is type="text", name="Passwd", autocomplete="off",
        // aria-label="Enter your password", and no form wraps it. The
        // heuristic must still treat the focused input as a password, not
        // a username candidate.
        let gmailPasswordField: AutofillField;

        beforeEach(() => {
          gmailPasswordField = createAutofillFieldMock({
            opid: "gmail-password",
            type: "text",
            htmlID: null,
            htmlName: "Passwd",
            autoCompleteType: "off",
            form: null,
            elementNumber: 1,
          });
          gmailPasswordField["label-aria"] = "Enter your password";
          pageDetails.forms = {};
          options.focusedFieldOpid = "gmail-password";
          jest.spyOn(autofillService as any, "inUntrustedIframe").mockResolvedValue(false);
          jest.spyOn(AutofillService, "fillByOpid");
        });

        it("fills the password value into the focused field (not the username value)", async () => {
          pageDetails.fields = [gmailPasswordField];

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
            fillScript,
            gmailPasswordField,
            options.cipher.login.password,
          );
          expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
            fillScript,
            gmailPasswordField,
            options.cipher.login.username,
          );
        });
      });

      describe("given a focused password-like field classified as registration", () => {
        // On a page with both a login form and a registration form, the
        // focused password field (classified as registration) must not be
        // treated as a username candidate just because the login fields win
        // prioritization. The guard must inspect the full passwordFields set,
        // not the post-prioritization subset.
        let loginPasswordField: AutofillField;
        let registrationPasswordField: AutofillField;

        beforeEach(() => {
          loginPasswordField = createAutofillFieldMock({
            opid: "login-password",
            type: "password",
            form: "login-form",
            autoCompleteType: "current-password",
            elementNumber: 1,
          });
          registrationPasswordField = createAutofillFieldMock({
            opid: "registration-password",
            type: "text",
            form: "register-form",
            htmlName: "newPasswd",
            autoCompleteType: "off",
            elementNumber: 2,
          });
          registrationPasswordField["label-aria"] = "Create a password";
          pageDetails.forms = {
            "login-form": createAutofillFormMock({ opid: "login-form" }),
            "register-form": createAutofillFormMock({
              opid: "register-form",
              htmlName: "register",
            }),
          };
          options.focusedFieldOpid = "registration-password";
          jest.spyOn(autofillService as any, "inUntrustedIframe").mockResolvedValue(false);
          jest.spyOn(AutofillService, "fillByOpid");
        });

        it("does not write the username value into the focused registration password field", async () => {
          pageDetails.fields = [loginPasswordField, registrationPasswordField];

          await autofillService["generateLoginFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService.fillByOpid).not.toHaveBeenCalledWith(
            fillScript,
            registrationPasswordField,
            options.cipher.login.username,
          );
        });
      });

      it("sets formless autosubmit when the login fields are not in a form", async () => {
        passwordField.form = null;
        pageDetails.fields = [passwordField];
        pageDetails.forms = {};
        options.autoSubmitLogin = true;

        const value = await autofillService["generateLoginFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.autosubmit).toEqual([null]);
      });
    });
  });

  describe("generateCardFillScript", () => {
    let fillScript: AutofillScript;
    let pageDetails: AutofillPageDetails;
    let filledFields: { [id: string]: AutofillField };
    let options: GenerateFillScriptOptions;

    beforeEach(() => {
      fillScript = createAutofillScriptMock({
        script: [],
      });
      pageDetails = createAutofillPageDetailsMock();
      filledFields = {
        "cardholderName-field": createAutofillFieldMock({
          opid: "cardholderName-field",
          form: "validFormId",
          elementNumber: 1,
          htmlName: "cc-name",
        }),
        "cardNumber-field": createAutofillFieldMock({
          opid: "cardNumber-field",
          form: "validFormId",
          elementNumber: 2,
          htmlName: "cc-number",
        }),
        "expMonth-field": createAutofillFieldMock({
          opid: "expMonth-field",
          form: "validFormId",
          elementNumber: 3,
          htmlName: "exp-month",
        }),
        "expYear-field": createAutofillFieldMock({
          opid: "expYear-field",
          form: "validFormId",
          elementNumber: 4,
          htmlName: "exp-year",
        }),
        "code-field": createAutofillFieldMock({
          opid: "code-field",
          form: "validFormId",
          elementNumber: 1,
          htmlName: "cvc",
        }),
      };
      options = createGenerateFillScriptOptionsMock();
      options.cipher.card = mock<CardView>();
    });

    it("returns null if the passed options contains a cipher with no card view", async () => {
      options.cipher.card = undefined;

      const value = await autofillService["generateCardFillScript"](
        fillScript,
        pageDetails,
        filledFields,
        options,
      );

      expect(value).toBeNull();
    });

    describe("given an invalid autofill field", () => {
      const unmodifiedFillScriptValues: AutofillScript = {
        autosubmit: null,
        itemType: "",
        properties: { delay_between_operations: 20 },
        requiresInsecurePageConfirmation: false,
        script: [],
        untrustedIframe: false,
      };

      it("returns an unmodified fill script when the field is a `span` field", async () => {
        const spanField = createAutofillFieldMock({
          opid: "span-field",
          form: "validFormId",
          elementNumber: 5,
          htmlName: "spanField",
          tagName: "span",
        });
        pageDetails.fields = [spanField];
        jest.spyOn(AutofillService, "isExcludedFieldType");

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(AutofillService["isExcludedFieldType"]).toHaveBeenCalled();
        expect(value).toStrictEqual(unmodifiedFillScriptValues);
      });

      AutoFillConstants.ExcludedAutofillTypes.forEach((excludedType) => {
        it(`returns an unmodified fill script when the field has a '${excludedType}' type`, async () => {
          const invalidField = createAutofillFieldMock({
            opid: `${excludedType}-field`,
            form: "validFormId",
            elementNumber: 5,
            htmlName: "invalidField",
            type: excludedType,
          });
          pageDetails.fields = [invalidField];
          jest.spyOn(AutofillService, "isExcludedFieldType");

          const value = await autofillService["generateCardFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(AutofillService["isExcludedFieldType"]).toHaveBeenCalledWith(
            invalidField,
            AutoFillConstants.ExcludedAutofillTypes,
          );
          expect(value).toStrictEqual(unmodifiedFillScriptValues);
        });
      });

      it("returns an unmodified fill script when the field is not viewable", async () => {
        const notViewableField = createAutofillFieldMock({
          opid: "invalid-field",
          form: "validFormId",
          elementNumber: 5,
          htmlName: "invalidField",
          type: "text",
          viewable: false,
        });
        pageDetails.fields = [notViewableField];
        jest.spyOn(AutofillService, "forCustomFieldsOnly");
        jest.spyOn(AutofillService, "isExcludedFieldType");

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(AutofillService.forCustomFieldsOnly).toHaveBeenCalledWith(notViewableField);
        expect(AutofillService["isExcludedFieldType"]).toHaveBeenCalled();
        expect(value).toStrictEqual(unmodifiedFillScriptValues);
      });
    });

    describe("given a valid set of autofill fields", () => {
      let cardholderNameField: AutofillField;
      let cardholderNameFieldView: FieldView;
      let cardNumberField: AutofillField;
      let cardNumberFieldView: FieldView;
      let expMonthField: AutofillField;
      let expMonthFieldView: FieldView;
      let expYearField: AutofillField;
      let expYearFieldView: FieldView;
      let codeField: AutofillField;
      let codeFieldView: FieldView;
      let brandField: AutofillField;
      let brandFieldView: FieldView;

      beforeEach(() => {
        cardholderNameField = createAutofillFieldMock({
          opid: "cardholderName",
          form: "validFormId",
          elementNumber: 1,
          htmlName: "cc-name",
        });
        cardholderNameFieldView = mock<FieldView>({ name: "cardholderName" });
        cardNumberField = createAutofillFieldMock({
          opid: "cardNumber",
          form: "validFormId",
          elementNumber: 2,
          htmlName: "cc-number",
        });
        cardNumberFieldView = mock<FieldView>({ name: "cardNumber" });
        expMonthField = createAutofillFieldMock({
          opid: "expMonth",
          form: "validFormId",
          elementNumber: 3,
          htmlName: "exp-month",
        });
        expMonthFieldView = mock<FieldView>({ name: "expMonth" });
        expYearField = createAutofillFieldMock({
          opid: "expYear",
          form: "validFormId",
          elementNumber: 4,
          htmlName: "exp-year",
        });
        expYearFieldView = mock<FieldView>({ name: "expYear" });
        codeField = createAutofillFieldMock({
          opid: "code",
          form: "validFormId",
          elementNumber: 1,
          htmlName: "cvc",
        });
        brandField = createAutofillFieldMock({
          opid: "brand",
          form: "validFormId",
          elementNumber: 1,
          htmlName: "card-brand",
        });
        brandFieldView = mock<FieldView>({ name: "brand" });
        codeFieldView = mock<FieldView>({ name: "code" });
        pageDetails.fields = [
          cardholderNameField,
          cardNumberField,
          expMonthField,
          expYearField,
          codeField,
          brandField,
        ];
        options.cipher.fields = [
          cardholderNameFieldView,
          cardNumberFieldView,
          expMonthFieldView,
          expYearFieldView,
          codeFieldView,
          brandFieldView,
        ];
        options.cipher.card.cardholderName = "testCardholderName";
        options.cipher.card.number = "testCardNumber";
        options.cipher.card.expMonth = "testExpMonth";
        options.cipher.card.expYear = "testExpYear";
        options.cipher.card.code = "testCode";
        options.cipher.card.brand = "testBrand";
        jest.spyOn(AutofillService, "forCustomFieldsOnly");
        jest.spyOn(AutofillService, "isExcludedFieldType");
        jest.spyOn(AutofillService as any, "isFieldMatch");
        jest.spyOn(autofillService as any, "makeScriptAction");
        jest.spyOn(AutofillService, "hasValue");
        jest.spyOn(autofillService as any, "fieldAttrsContain");
        jest.spyOn(AutofillService, "fillByOpid");
        jest.spyOn(autofillService as any, "makeScriptActionWithValue");
      });

      it("returns a fill script containing all of the passed card fields", async () => {
        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(AutofillService.forCustomFieldsOnly).toHaveBeenCalledTimes(6);
        expect(AutofillService["isExcludedFieldType"]).toHaveBeenCalledTimes(6);
        expect(AutofillService["isFieldMatch"]).toHaveBeenCalled();
        expect(autofillService["makeScriptAction"]).toHaveBeenCalledTimes(4);
        expect(AutofillService["hasValue"]).toHaveBeenCalledTimes(6);
        expect(autofillService["fieldAttrsContain"]).toHaveBeenCalledTimes(3);
        expect(AutofillService["fillByOpid"]).toHaveBeenCalledTimes(6);
        expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledTimes(4);
        expect(value).toStrictEqual({
          autosubmit: null,
          itemType: "",
          properties: {
            delay_between_operations: 20,
          },
          requiresInsecurePageConfirmation: false,
          script: [
            ["click_on_opid", "cardholderName"],
            ["focus_by_opid", "cardholderName"],
            ["fill_by_opid", "cardholderName", "testCardholderName"],
            ["click_on_opid", "cardNumber"],
            ["focus_by_opid", "cardNumber"],
            ["fill_by_opid", "cardNumber", "testCardNumber"],
            ["click_on_opid", "code"],
            ["focus_by_opid", "code"],
            ["fill_by_opid", "code", "testCode"],
            ["click_on_opid", "brand"],
            ["focus_by_opid", "brand"],
            ["fill_by_opid", "brand", "testBrand"],
            ["click_on_opid", "expMonth"],
            ["focus_by_opid", "expMonth"],
            ["fill_by_opid", "expMonth", "testExpMonth"],
            ["click_on_opid", "expYear"],
            ["focus_by_opid", "expYear"],
            ["fill_by_opid", "expYear", "testExpYear"],
          ],
          untrustedIframe: false,
        });
      });
    });

    describe("given no field matching a cardholder name keyword", () => {
      const cardholderNameFill = expect.arrayContaining(["testCardholderName"]);
      let cardNumberField: AutofillField;
      let codeField: AutofillField;
      let nameOnCardField: AutofillField;

      beforeEach(() => {
        cardNumberField = createAutofillFieldMock({
          opid: "cardNumber",
          form: "validFormId",
          htmlName: "cc-number",
        });
        codeField = createAutofillFieldMock({ opid: "code", form: "validFormId", htmlName: "cvc" });
        nameOnCardField = createAutofillFieldMock({
          opid: "nameOnCard",
          form: "validFormId",
          htmlName: "nameOnCard",
        });
        options.cipher.card.cardholderName = "testCardholderName";
        options.cipher.card.number = "testCardNumber";
        options.cipher.card.code = "testCode";
      });

      it("fills the sole name-like field in the card form with the cardholder name", async () => {
        pageDetails.fields = [nameOnCardField, cardNumberField, codeField];

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script).toContainEqual(["fill_by_opid", "nameOnCard", "testCardholderName"]);
      });

      it("does not fill a cardholder name when several fields in the card form look like names", async () => {
        pageDetails.fields = [
          createAutofillFieldMock({
            opid: "firstName",
            form: "validFormId",
            htmlName: "firstName",
          }),
          createAutofillFieldMock({ opid: "lastName", form: "validFormId", htmlName: "lastName" }),
          cardNumberField,
          codeField,
        ];

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script).not.toContainEqual(cardholderNameFill);
      });

      it("does not fill a cardholder name when the page has no CVV field", async () => {
        pageDetails.fields = [nameOnCardField, cardNumberField];

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script).not.toContainEqual(cardholderNameFill);
      });

      it.each([
        { htmlName: "firstName" },
        { htmlName: "lastName" },
        { htmlName: "field_1", autoCompleteType: "given-name" },
      ])("does not fill a cardholder name into a lone partial name field %o", async (attrs) => {
        pageDetails.fields = [
          createAutofillFieldMock({ opid: "partialName", form: "validFormId", ...attrs }),
          cardNumberField,
          codeField,
        ];

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script).not.toContainEqual(cardholderNameFill);
      });

      it("ignores name-like fields outside the card number's form", async () => {
        pageDetails.fields = [
          nameOnCardField,
          createAutofillFieldMock({
            opid: "shippingName",
            form: "otherFormId",
            htmlName: "shippingName",
          }),
          cardNumberField,
          codeField,
        ];

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script).toContainEqual(["fill_by_opid", "nameOnCard", "testCardholderName"]);
      });
    });

    describe("given an expiration month field", () => {
      let expMonthField: AutofillField;
      let expMonthFieldView: FieldView;

      beforeEach(() => {
        expMonthField = createAutofillFieldMock({
          opid: "expMonth",
          form: "validFormId",
          elementNumber: 3,
          htmlName: "exp-month",
          selectInfo: {
            options: [
              ["January", "01"],
              ["February", "02"],
              ["March", "03"],
              ["April", "04"],
              ["May", "05"],
              ["June", "06"],
              ["July", "07"],
              ["August", "08"],
              ["September", "09"],
              ["October", "10"],
              ["November", "11"],
              ["December", "12"],
            ],
          },
        });
        expMonthFieldView = mock<FieldView>({ name: "expMonth" });
        pageDetails.fields = [expMonthField];
        options.cipher.fields = [expMonthFieldView];
        options.cipher.card.expMonth = "05";
      });

      it("returns an expiration month parsed from found select options within the field", async () => {
        const testValue = "sometestvalue";
        expMonthField.selectInfo.options[4] = ["May", testValue];

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script[2]).toStrictEqual(["fill_by_opid", expMonthField.opid, testValue]);
      });

      it("returns an expiration month parsed from found select options within the field when the select field has an empty option at the end of the list of options", async () => {
        const testValue = "sometestvalue";
        expMonthField.selectInfo.options[4] = ["May", testValue];
        expMonthField.selectInfo.options.push(["", ""]);

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script[2]).toStrictEqual(["fill_by_opid", expMonthField.opid, testValue]);
      });

      it("returns an expiration month parsed from found select options within the field when the select field has an empty option at the start of the list of options", async () => {
        const testValue = "sometestvalue";
        expMonthField.selectInfo.options[4] = ["May", testValue];
        expMonthField.selectInfo.options.unshift(["", ""]);

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script[2]).toStrictEqual(["fill_by_opid", expMonthField.opid, testValue]);
      });

      it("returns an expiration month with a zero attached if the field requires two characters, and the vault item has only one character", async () => {
        options.cipher.card.expMonth = "5";
        expMonthField.selectInfo = null;
        expMonthField.placeholder = "mm";
        expMonthField.maxLength = 2;

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script[2]).toStrictEqual(["fill_by_opid", expMonthField.opid, "05"]);
      });
    });

    describe("given an expiration year field", () => {
      let expYearField: AutofillField;
      let expYearFieldView: FieldView;

      beforeEach(() => {
        expYearField = createAutofillFieldMock({
          opid: "expYear",
          form: "validFormId",
          elementNumber: 3,
          htmlName: "exp-year",
          selectInfo: {
            options: [
              ["2023", "2023"],
              ["2024", "2024"],
              ["2025", "2025"],
            ],
          },
        });
        expYearFieldView = mock<FieldView>({ name: "expYear" });
        pageDetails.fields = [expYearField];
        options.cipher.fields = [expYearFieldView];
        options.cipher.card.expYear = "2024";
      });

      it("returns an expiration year parsed from the select options if an exact match is found for either the select option text or value", async () => {
        const someTestValue = "sometestvalue";
        expYearField.selectInfo.options[1] = ["2024", someTestValue];
        options.cipher.card.expYear = someTestValue;

        let value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script[2]).toStrictEqual(["fill_by_opid", expYearField.opid, someTestValue]);

        expYearField.selectInfo.options[1] = [someTestValue, "2024"];

        value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script[2]).toStrictEqual(["fill_by_opid", expYearField.opid, someTestValue]);
      });

      it("returns an expiration year parsed from the select options if the value of an option contains only two characters and the vault item value contains four characters", async () => {
        const yearValue = "26";
        expYearField.selectInfo.options.push(["The year 2026", yearValue]);
        options.cipher.card.expYear = "2026";

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script[2]).toStrictEqual(["fill_by_opid", expYearField.opid, yearValue]);
      });

      it("returns an expiration year parsed from the select options if the vault of an option is separated by a colon", async () => {
        const yearValue = "26";
        const colonSeparatedYearValue = `2:0${yearValue}`;
        expYearField.selectInfo.options.push(["The year 2026", colonSeparatedYearValue]);
        options.cipher.card.expYear = yearValue;

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script[2]).toStrictEqual([
          "fill_by_opid",
          expYearField.opid,
          colonSeparatedYearValue,
        ]);
      });

      it("returns an expiration year with `20` prepended to the vault item value if the field to be filled expects a `yyyy` format but the vault item only has two characters", async () => {
        const yearValue = "26";
        expYearField.selectInfo = null;
        expYearField.placeholder = "yyyy";
        expYearField.maxLength = 4;
        options.cipher.card.expYear = yearValue;

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script[2]).toStrictEqual([
          "fill_by_opid",
          expYearField.opid,
          `20${yearValue}`,
        ]);
      });

      it("returns an expiration year with only the last two values if the field to be filled expects a `yy` format but the vault item contains four characters", async () => {
        const yearValue = "26";
        expYearField.selectInfo = null;
        expYearField.placeholder = "yy";
        expYearField.maxLength = 2;
        options.cipher.card.expYear = `20${yearValue}`;

        const value = await autofillService["generateCardFillScript"](
          fillScript,
          pageDetails,
          filledFields,
          options,
        );

        expect(value.script[2]).toStrictEqual(["fill_by_opid", expYearField.opid, yearValue]);
      });
    });

    const expectedDateFormats = [
      ["mm/yyyy", "05/2024"],
      ["mm/YYYY", "05/2024"],
      ["mm/yy", "05/24"],
      ["MM/YY", "05/24"],
      ["yyyy/mm", "2024/05"],
      ["yy/mm", "24/05"],
      ["mm-yyyy", "05-2024"],
      ["mm-yy", "05-24"],
      ["yyyy-mm", "2024-05"],
      ["yy-mm", "24-05"],
      ["yyyymm", "202405"],
      ["yymm", "2405"],
      ["YYMM", "2405"],
      ["mmyyyy", "052024"],
      ["mmyy", "0524"],
    ];
    describe("given a generic expiration date field", () => {
      let expirationDateField: AutofillField;
      let expirationDateFieldView: FieldView;

      beforeEach(() => {
        configService.getFeatureFlag.mockResolvedValue(false);
        expirationDateField = createAutofillFieldMock({
          opid: "expirationDate",
          form: "validFormId",
          elementNumber: 3,
          htmlName: "expiration-date",
        });
        filledFields["exp-field"] = expirationDateField;
        expirationDateFieldView = mock<FieldView>({ name: "exp" });
        pageDetails.fields = [expirationDateField];
        options.cipher.fields = [expirationDateFieldView];
        options.cipher.card.expMonth = "05";
        options.cipher.card.expYear = "2024";
      });

      expectedDateFormats.forEach((dateFormat, index) => {
        it(`returns an expiration date format matching '${dateFormat[0]}'`, async () => {
          expirationDateField.placeholder = dateFormat[0];

          // test alternate stored cipher value formats
          if (index === 0) {
            options.cipher.card.expYear = "24";
          }
          if (index === 1) {
            options.cipher.card.expMonth = "5";
          }

          const value = await autofillService["generateCardFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(value.script[2]).toStrictEqual(["fill_by_opid", "expirationDate", dateFormat[1]]);
        });
      });
    });

    const extraExpectedDateFormats = [
      ...expectedDateFormats,
      ["m yy", "5 24"],
      ["m yyyy", "5 2024"],
      ["m-yy", "5-24"],
      ["m-yyyy", "5-2024"],
      ["m.yy", "5.24"],
      ["m.yyyy", "5.2024"],
      ["m/yy", "5/24"],
      ["m/yyyy", "5/2024"],
      ["mm åååå", "05 2024"],
      ["mm yy", "05 24"],
      ["mm yyyy", "05 2024"],
      ["mm.yy", "05.24"],
      ["mm.yyyy", "05.2024"],
      ["myy", "524"],
      ["myyyy", "52024"],
      ["yy m", "24 5"],
      ["yy mm", "24 05"],
      ["yy mm", "24 05"],
      ["yy-m", "24-5"],
      ["yy.m", "24.5"],
      ["yy.mm", "24.05"],
      ["yy/m", "24/5"],
      ["yym", "245"],
      ["yyyy m", "2024 5"],
      ["yyyy mm", "2024 05"],
      ["yyyy-m", "2024-5"],
      ["yyyy.m", "2024.5"],
      ["yyyy.mm", "2024.05"],
      ["yyyy/m", "2024/5"],
      ["yyyym", "20245"],
      ["мм гг", "05 24"],
    ];
    describe("given a generic expiration date field with the `enable-new-card-combined-expiry-autofill` feature-flag enabled", () => {
      let expirationDateField: AutofillField;
      let expirationDateFieldView: FieldView;

      beforeEach(() => {
        configService.getFeatureFlag.mockResolvedValue(true);
        expirationDateField = createAutofillFieldMock({
          opid: "expirationDate",
          form: "validFormId",
          elementNumber: 3,
          htmlName: "expiration-date",
        });
        filledFields["exp-field"] = expirationDateField;
        expirationDateFieldView = mock<FieldView>({ name: "exp" });
        pageDetails.fields = [expirationDateField];
        options.cipher.fields = [expirationDateFieldView];
        options.cipher.card.expMonth = "05";
        options.cipher.card.expYear = "2024";
      });

      afterEach(() => {
        configService.getFeatureFlag.mockResolvedValue(false);
      });

      extraExpectedDateFormats.forEach((dateFormat, index) => {
        it(`feature-flagged logic returns an expiration date format matching '${dateFormat[0]}'`, async () => {
          expirationDateField.placeholder = dateFormat[0];

          // test alternate stored cipher value formats
          if (index === 0) {
            options.cipher.card.expYear = "24";
          }
          if (index === 1) {
            options.cipher.card.expMonth = "05";
          }

          const value = await autofillService["generateCardFillScript"](
            fillScript,
            pageDetails,
            filledFields,
            options,
          );

          expect(value.script[2]).toStrictEqual(["fill_by_opid", "expirationDate", dateFormat[1]]);
        });
      });
    });
  });

  describe("inUntrustedIframe", () => {
    it("returns a false value if the passed pageUrl is equal to the options tabUrl", async () => {
      const pageUrl = "https://www.example.com";
      const tabUrl = "https://www.example.com";
      const generateFillScriptOptions = createGenerateFillScriptOptionsMock({ tabUrl });
      generateFillScriptOptions.cipher.login.matchesUri = jest.fn().mockReturnValueOnce(true);

      const result = await autofillService["inUntrustedIframe"](pageUrl, generateFillScriptOptions);

      expect(generateFillScriptOptions.cipher.login.matchesUri).not.toHaveBeenCalled();
      expect(result).toBe(false);
    });

    it("returns a false value if the passed pageUrl matches the domain of the tabUrl", async () => {
      const pageUrl = "https://subdomain.example.com";
      const tabUrl = "https://www.example.com";
      const equivalentDomains = new Set([
        "ejemplo.es",
        "example.co.uk",
        "example.com",
        "exampleapp.com",
      ]);
      const generateFillScriptOptions = createGenerateFillScriptOptionsMock({ tabUrl });
      generateFillScriptOptions.cipher.login.matchesUri = jest.fn().mockReturnValueOnce(true);

      const result = await autofillService["inUntrustedIframe"](pageUrl, generateFillScriptOptions);

      expect(generateFillScriptOptions.cipher.login.matchesUri).toHaveBeenCalledWith(
        pageUrl,
        equivalentDomains,
        generateFillScriptOptions.defaultUriMatch,
      );
      expect(result).toBe(false);
    });

    it("returns a true value if the passed pageUrl does not match the domain of the tabUrl", async () => {
      const equivalentDomains = new Set([
        "ejemplo.es",
        "example.co.uk",
        "example.com",
        "exampleapp.com",
      ]);
      const pageUrl = "https://subdomain.example.com";
      const tabUrl = "https://www.not-example.com";
      const generateFillScriptOptions = createGenerateFillScriptOptionsMock({ tabUrl });
      generateFillScriptOptions.cipher.login.matchesUri = jest.fn().mockReturnValueOnce(false);

      // Mock getUrlEquivalentDomains to return the expected domains
      jest
        .spyOn(domainSettingsService, "getUrlEquivalentDomains")
        .mockReturnValue(of(equivalentDomains));

      const result = await autofillService["inUntrustedIframe"](pageUrl, generateFillScriptOptions);

      expect(generateFillScriptOptions.cipher.login.matchesUri).toHaveBeenCalledWith(
        pageUrl,
        equivalentDomains,
        generateFillScriptOptions.defaultUriMatch,
      );
      expect(result).toBe(true);
    });
  });

  describe("requiresInsecurePageConfirmation", () => {
    let generateFillScriptOptions: GenerateFillScriptOptions;

    function createLoginUriView(uri: string, match?: UriMatchStrategySetting): LoginUriView {
      const loginUriView = new LoginUriView();
      loginUriView.uri = uri;
      loginUriView.match = match;
      return loginUriView;
    }

    function setLoginUris(loginUriViews: LoginUriView[]) {
      const loginView = new LoginView();
      loginView.uris = loginUriViews;
      generateFillScriptOptions.cipher.login = loginView;
    }

    beforeEach(() => {
      generateFillScriptOptions = createGenerateFillScriptOptionsMock();
    });

    describe("returns true when the page is served over http and...", () => {
      it.each([
        ["an identically spelled https uri", "https://example.com", "http://example.com/login"],
        ["a unicode IDN https uri", "https://测试.com", "http://xn--0zwm56d.com/login"],
        ["a punycode IDN https uri", "https://xn--0zwm56d.com", "http://xn--0zwm56d.com/login"],
        ["an uppercase hostname https uri", "https://EXAMPLE.com", "http://example.com/login"],
        ["an uppercase scheme https uri", "HTTPS://example.com", "http://example.com/login"],
        ["an https uri with a port", "https://example.com:8764", "http://example.com:8764/login"],
        [
          "an https uri for the parent domain of the page",
          "https://example.com",
          "http://login.example.com/",
        ],
      ])("the cipher has %s", async (_description, savedUri, pageUrl) => {
        setLoginUris([createLoginUriView(savedUri)]);

        const result = await autofillService["requiresInsecurePageConfirmation"](
          pageUrl,
          generateFillScriptOptions,
        );

        expect(result).toBe(true);
      });

      it("the cipher has an https uri on the page's host whose match strategy does not match the page", async () => {
        setLoginUris([
          createLoginUriView("https://example.com/other-path", UriMatchStrategy.Exact),
        ]);

        const result = await autofillService["requiresInsecurePageConfirmation"](
          "http://example.com/login",
          generateFillScriptOptions,
        );

        expect(result).toBe(true);
      });

      it("the cipher has a host match https uri on the page's hostname with a different port", async () => {
        setLoginUris([createLoginUriView("https://example.com:8443", UriMatchStrategy.Host)]);

        const result = await autofillService["requiresInsecurePageConfirmation"](
          "http://example.com:8080/login",
          generateFillScriptOptions,
        );

        expect(result).toBe(true);
      });

      it("the cipher has an exact match https uri for the https version of the page", async () => {
        setLoginUris([createLoginUriView("https://example.com/login", UriMatchStrategy.Exact)]);

        const result = await autofillService["requiresInsecurePageConfirmation"](
          "http://example.com/login",
          generateFillScriptOptions,
        );

        expect(result).toBe(true);
      });
    });

    describe("returns false when...", () => {
      it("the page is served over https", async () => {
        setLoginUris([createLoginUriView("https://example.com")]);

        const result = await autofillService["requiresInsecurePageConfirmation"](
          "https://example.com/login",
          generateFillScriptOptions,
        );

        expect(result).toBe(false);
      });

      it("the cipher has no login data", async () => {
        generateFillScriptOptions.cipher.login = undefined;

        const result = await autofillService["requiresInsecurePageConfirmation"](
          "http://example.com/login",
          generateFillScriptOptions,
        );

        expect(result).toBe(false);
      });

      it("the cipher only has http uris", async () => {
        setLoginUris([createLoginUriView("http://example.com")]);

        const result = await autofillService["requiresInsecurePageConfirmation"](
          "http://example.com/login",
          generateFillScriptOptions,
        );

        expect(result).toBe(false);
      });

      it("the cipher's only https uri for the page has a match strategy of Never", async () => {
        setLoginUris([
          createLoginUriView("http://example.com"),
          createLoginUriView("https://example.com", UriMatchStrategy.Never),
        ]);

        const result = await autofillService["requiresInsecurePageConfirmation"](
          "http://example.com/login",
          generateFillScriptOptions,
        );

        expect(result).toBe(false);
      });

      it("the cipher's https uris do not apply to the page", async () => {
        setLoginUris([
          createLoginUriView("http://example.com"),
          createLoginUriView("https://some-other-uri.com"),
        ]);

        const result = await autofillService["requiresInsecurePageConfirmation"](
          "http://example.com/login",
          generateFillScriptOptions,
        );

        expect(result).toBe(false);
      });

      it("the cipher has a regular expression uri that cannot be parsed as a url", async () => {
        setLoginUris([
          createLoginUriView("^https://example\\.com/.*$", UriMatchStrategy.RegularExpression),
        ]);

        const result = await autofillService["requiresInsecurePageConfirmation"](
          "http://example.com/login",
          generateFillScriptOptions,
        );

        expect(result).toBe(false);
      });
    });
  });

  describe("fieldAttrsContain", () => {
    let cardNumberField: AutofillField;

    beforeEach(() => {
      cardNumberField = createAutofillFieldMock({
        opid: "cardNumber",
        form: "validFormId",
        elementNumber: 1,
        htmlName: "card-number",
      });
    });

    it("returns false if a field is not passed", () => {
      const value = autofillService["fieldAttrsContain"](null, "data-foo");

      expect(value).toBe(false);
    });

    it("returns false if the field does not contain the passed attribute", () => {
      const value = autofillService["fieldAttrsContain"](cardNumberField, "data-foo");

      expect(value).toBe(false);
    });

    it("returns true if the field contains the passed attribute", () => {
      const value = autofillService["fieldAttrsContain"](cardNumberField, "card-number");

      expect(value).toBe(true);
    });
  });

  describe("generateIdentityFillScript", () => {
    let fillScript: AutofillScript;
    let pageDetails: AutofillPageDetails;
    let filledFields: { [id: string]: AutofillField };
    let options: GenerateFillScriptOptions;

    beforeEach(() => {
      fillScript = createAutofillScriptMock({ script: [] });
      pageDetails = createAutofillPageDetailsMock();
      filledFields = {};
      options = createGenerateFillScriptOptionsMock();
      options.cipher.identity = mock<IdentityView>();
    });

    it("returns null if an identify is not found within the cipher", async () => {
      options.cipher.identity = null;
      jest.spyOn(autofillService as any, "makeScriptAction");
      jest.spyOn(autofillService as any, "makeScriptActionWithValue");

      const value = await autofillService["generateIdentityFillScript"](
        fillScript,
        pageDetails,
        filledFields,
        options,
      );

      expect(value).toBeNull();
      expect(autofillService["makeScriptAction"]).not.toHaveBeenCalled();
      expect(autofillService["makeScriptActionWithValue"]).not.toHaveBeenCalled();
    });

    describe("given a set of page details that contains fields", () => {
      const firstName = "John";
      const middleName = "A";
      const lastName = "Doe";

      beforeEach(() => {
        pageDetails.fields = [];
        jest.spyOn(AutofillService, "forCustomFieldsOnly");
        jest.spyOn(AutofillService, "isExcludedFieldType");
        jest.spyOn(AutofillService as any, "isFieldMatch");
        jest.spyOn(autofillService as any, "makeScriptAction");
        jest.spyOn(autofillService as any, "makeScriptActionWithValue");
      });

      let isRefactorFeatureFlagSet = false;
      for (let index = 0; index < 2; index++) {
        describe(`when the isRefactorFeatureFlagSet is ${isRefactorFeatureFlagSet}`, () => {
          beforeEach(() => {
            configService.getFeatureFlag.mockResolvedValue(isRefactorFeatureFlagSet);
          });

          afterAll(() => {
            isRefactorFeatureFlagSet = true;
          });

          it("will not attempt to match custom fields", async () => {
            const customField = createAutofillFieldMock({ tagName: "span" });
            pageDetails.fields.push(customField);

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(AutofillService.forCustomFieldsOnly).toHaveBeenCalledWith(customField);
            expect(AutofillService["isExcludedFieldType"]).toHaveBeenCalled();
            expect(AutofillService["isFieldMatch"]).not.toHaveBeenCalled();
            expect(value.script).toStrictEqual([]);
          });

          it("will not attempt to match a field that is of an excluded type", async () => {
            const excludedField = createAutofillFieldMock({ type: "hidden" });
            pageDetails.fields.push(excludedField);

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(AutofillService.forCustomFieldsOnly).toHaveBeenCalledWith(excludedField);
            expect(AutofillService["isFieldMatch"]).not.toHaveBeenCalled();
            expect(value.script).toStrictEqual([]);
          });

          it("will not attempt to match a field that is not viewable", async () => {
            const viewableField = createAutofillFieldMock({ viewable: false });
            pageDetails.fields.push(viewableField);

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(AutofillService.forCustomFieldsOnly).toHaveBeenCalledWith(viewableField);
            expect(AutofillService["isExcludedFieldType"]).toHaveBeenCalled();
            expect(AutofillService["isFieldMatch"]).not.toHaveBeenCalled();
            expect(value.script).toStrictEqual([]);
          });

          it("will match a full name field to the vault item identity value", async () => {
            const fullNameField = createAutofillFieldMock({
              opid: "fullName",
              htmlName: "full-name",
            });
            pageDetails.fields = [fullNameField];
            options.cipher.identity.firstName = firstName;
            options.cipher.identity.middleName = middleName;
            options.cipher.identity.lastName = lastName;

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
              fillScript,
              `${firstName} ${middleName} ${lastName}`,
              fullNameField,
              filledFields,
            );
            expect(value.script[2]).toStrictEqual([
              "fill_by_opid",
              fullNameField.opid,
              `${firstName} ${middleName} ${lastName}`,
            ]);
          });

          it("will match a full name field to the a vault item that only has a last name", async () => {
            const fullNameField = createAutofillFieldMock({
              opid: "fullName",
              htmlName: "full-name",
            });
            pageDetails.fields = [fullNameField];
            options.cipher.identity.firstName = "";
            options.cipher.identity.middleName = "";
            options.cipher.identity.lastName = lastName;

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
              fillScript,
              lastName,
              fullNameField,
              filledFields,
            );
            expect(value.script[2]).toStrictEqual(["fill_by_opid", fullNameField.opid, lastName]);
          });

          it("will match first name, middle name, and last name fields to the vault item identity value", async () => {
            const firstNameField = createAutofillFieldMock({
              opid: "firstName",
              htmlName: "first-name",
            });
            const middleNameField = createAutofillFieldMock({
              opid: "middleName",
              htmlName: "middle-name",
            });
            const lastNameField = createAutofillFieldMock({
              opid: "lastName",
              htmlName: "last-name",
            });
            pageDetails.fields = [firstNameField, middleNameField, lastNameField];
            options.cipher.identity.firstName = firstName;
            options.cipher.identity.middleName = middleName;
            options.cipher.identity.lastName = lastName;

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
              fillScript,
              options.cipher.identity.firstName,
              firstNameField,
              filledFields,
            );
            expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
              fillScript,
              options.cipher.identity.middleName,
              middleNameField,
              filledFields,
            );
            expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
              fillScript,
              options.cipher.identity.lastName,
              lastNameField,
              filledFields,
            );
            expect(value.script[2]).toStrictEqual(["fill_by_opid", firstNameField.opid, firstName]);
            expect(value.script[5]).toStrictEqual([
              "fill_by_opid",
              middleNameField.opid,
              middleName,
            ]);
            expect(value.script[8]).toStrictEqual(["fill_by_opid", lastNameField.opid, lastName]);
          });

          it("will match title and email fields to the vault item identity value", async () => {
            const titleField = createAutofillFieldMock({ opid: "title", htmlName: "title" });
            const emailField = createAutofillFieldMock({ opid: "email", htmlName: "email" });
            pageDetails.fields = [titleField, emailField];
            const title = "Mr.";
            const email = "email@example.com";
            options.cipher.identity.title = title;
            options.cipher.identity.email = email;

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
              fillScript,
              options.cipher.identity.title,
              titleField,
              filledFields,
            );
            expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
              fillScript,
              options.cipher.identity.email,
              emailField,
              filledFields,
            );
            expect(value.script[2]).toStrictEqual(["fill_by_opid", titleField.opid, title]);
            expect(value.script[5]).toStrictEqual(["fill_by_opid", emailField.opid, email]);
          });

          it("will match a full address field to the vault item identity values", async () => {
            const fullAddressField = createAutofillFieldMock({
              opid: "fullAddress",
              htmlName: "address",
            });
            pageDetails.fields = [fullAddressField];
            const address1 = "123 Main St.";
            const address2 = "Apt. 1";
            const address3 = "P.O. Box 123";
            options.cipher.identity.address1 = address1;
            options.cipher.identity.address2 = address2;
            options.cipher.identity.address3 = address3;

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
              fillScript,
              `${address1}, ${address2}, ${address3}`,
              fullAddressField,
              filledFields,
            );
            expect(value.script[2]).toStrictEqual([
              "fill_by_opid",
              fullAddressField.opid,
              `${address1}, ${address2}, ${address3}`,
            ]);
          });

          it("will match address1, address2, address3, postalCode, city, state, country, phone, username, and company fields to their corresponding vault item identity values", async () => {
            const address1Field = createAutofillFieldMock({
              opid: "address1",
              htmlName: "address-1",
            });
            const address2Field = createAutofillFieldMock({
              opid: "address2",
              htmlName: "address-2",
            });
            const address3Field = createAutofillFieldMock({
              opid: "address3",
              htmlName: "address-3",
            });
            const postalCodeField = createAutofillFieldMock({
              opid: "postalCode",
              htmlName: "postal-code",
            });
            const cityField = createAutofillFieldMock({ opid: "city", htmlName: "city" });
            const stateField = createAutofillFieldMock({ opid: "state", htmlName: "state" });
            const countryField = createAutofillFieldMock({ opid: "country", htmlName: "country" });
            const phoneField = createAutofillFieldMock({ opid: "phone", htmlName: "phone" });
            const usernameField = createAutofillFieldMock({
              opid: "username",
              htmlName: "username",
            });
            const companyField = createAutofillFieldMock({ opid: "company", htmlName: "company" });
            pageDetails.fields = [
              address1Field,
              address2Field,
              address3Field,
              postalCodeField,
              cityField,
              stateField,
              countryField,
              phoneField,
              usernameField,
              companyField,
            ];
            const address1 = "123 Main St.";
            const address2 = "Apt. 1";
            const address3 = "P.O. Box 123";
            const postalCode = "12345";
            const city = "City";
            const state = "TX";
            const country = "US";
            const phone = "123-456-7890";
            const username = "username";
            const company = "Company";
            options.cipher.identity.address1 = address1;
            options.cipher.identity.address2 = address2;
            options.cipher.identity.address3 = address3;
            options.cipher.identity.postalCode = postalCode;
            options.cipher.identity.city = city;
            options.cipher.identity.state = state;
            options.cipher.identity.country = country;
            options.cipher.identity.phone = phone;
            options.cipher.identity.username = username;
            options.cipher.identity.company = company;

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(value.script).toContainEqual(["fill_by_opid", address1Field.opid, address1]);
            expect(value.script).toContainEqual(["fill_by_opid", address2Field.opid, address2]);
            expect(value.script).toContainEqual(["fill_by_opid", address3Field.opid, address3]);
            expect(value.script).toContainEqual(["fill_by_opid", postalCodeField.opid, postalCode]);
            expect(value.script).toContainEqual(["fill_by_opid", cityField.opid, city]);
            expect(value.script).toContainEqual(["fill_by_opid", stateField.opid, state]);
            expect(value.script).toContainEqual(["fill_by_opid", countryField.opid, country]);
            expect(value.script).toContainEqual(["fill_by_opid", phoneField.opid, phone]);
            expect(value.script).toContainEqual(["fill_by_opid", usernameField.opid, username]);
            expect(value.script).toContainEqual(["fill_by_opid", companyField.opid, company]);
          });

          it("will find the two character IsoState value for an identity cipher that contains the full name of a state", async () => {
            const stateField = createAutofillFieldMock({ opid: "state", htmlName: "state" });
            pageDetails.fields = [stateField];
            const state = "California";
            options.cipher.identity.state = state;

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
              fillScript,
              "CA",
              expect.anything(),
              expect.anything(),
            );
            expect(value.script[2]).toStrictEqual(["fill_by_opid", stateField.opid, "CA"]);
          });

          it("will find the two character IsoProvince value for an identity cipher that contains the full name of a province", async () => {
            const stateField = createAutofillFieldMock({ opid: "state", htmlName: "state" });
            pageDetails.fields = [stateField];
            const state = "Ontario";
            options.cipher.identity.state = state;

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
              fillScript,
              "ON",
              expect.anything(),
              expect.anything(),
            );
            expect(value.script[2]).toStrictEqual(["fill_by_opid", stateField.opid, "ON"]);
          });

          it("will find the two character IsoCountry value for an identity cipher that contains the full name of a country", async () => {
            const countryField = createAutofillFieldMock({ opid: "country", htmlName: "country" });
            pageDetails.fields = [countryField];
            const country = "Somalia";
            options.cipher.identity.country = country;

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
              fillScript,
              "SO",
              expect.anything(),
              expect.anything(),
            );
            expect(value.script[2]).toStrictEqual(["fill_by_opid", countryField.opid, "SO"]);
          });

          it("will fill the stored state value when it is not the name of a US state or Canadian province", async () => {
            const stateField = createAutofillFieldMock({ opid: "state", htmlName: "state" });
            pageDetails.fields = [stateField];
            options.cipher.identity.state = "Huelva";

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(value.script).toContainEqual(["fill_by_opid", stateField.opid, "Huelva"]);
          });

          it("will select the state option that matches the stored value when it is not the name of a US state or Canadian province", async () => {
            const stateField = createAutofillFieldMock({
              opid: "state",
              htmlName: "id_state",
              tagName: "select",
              type: "select-one",
              selectInfo: {
                options: [
                  ["-- Seleccione --", ""],
                  ["Huelva", "339"],
                  ["Sevilla", "349"],
                ],
              },
            });
            pageDetails.fields = [stateField];
            options.cipher.identity.state = "Huelva";

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(value.script).toContainEqual(["fill_by_opid", stateField.opid, "339"]);
          });

          it("will select the state option by its full name when the select has no option for the ISO code", async () => {
            const stateField = createAutofillFieldMock({
              opid: "state",
              htmlName: "state",
              tagName: "select",
              type: "select-one",
              selectInfo: {
                options: [
                  ["California", "5"],
                  ["Texas", "43"],
                ],
              },
            });
            pageDetails.fields = [stateField];
            options.cipher.identity.state = "California";

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(value.script).toContainEqual(["fill_by_opid", stateField.opid, "5"]);
          });

          it("will still prefer the ISO code for a state select that lists it", async () => {
            const stateField = createAutofillFieldMock({
              opid: "state",
              htmlName: "state",
              tagName: "select",
              type: "select-one",
              selectInfo: {
                options: [
                  ["CA", "CA"],
                  ["California", "california-full-name"],
                ],
              },
            });
            pageDetails.fields = [stateField];
            options.cipher.identity.state = "California";

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(value.script).toContainEqual(["fill_by_opid", stateField.opid, "CA"]);
            expect(value.script).not.toContainEqual([
              "fill_by_opid",
              stateField.opid,
              "california-full-name",
            ]);
          });

          it("will not fill a state select that has no option for the ISO code or the stored value", async () => {
            const stateField = createAutofillFieldMock({
              opid: "state",
              htmlName: "state",
              tagName: "select",
              type: "select-one",
              selectInfo: {
                options: [["Sevilla", "349"]],
              },
            });
            pageDetails.fields = [stateField];
            options.cipher.identity.state = "Huelva";

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(
              value.script.filter(
                ([action, opid]) => action === "fill_by_opid" && opid === stateField.opid,
              ),
            ).toHaveLength(0);
          });

          it("will fill the stored country value when no ISO code is known for it", async () => {
            const countryField = createAutofillFieldMock({ opid: "country", htmlName: "country" });
            pageDetails.fields = [countryField];
            options.cipher.identity.country = "España";

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(value.script).toContainEqual(["fill_by_opid", countryField.opid, "España"]);
          });

          it("will select the country option by its full name when the select has no option for the ISO code", async () => {
            const countryField = createAutofillFieldMock({
              opid: "country",
              htmlName: "id_country",
              tagName: "select",
              type: "select-one",
              selectInfo: {
                options: [
                  ["Germany", "1"],
                  ["Spain", "6"],
                ],
              },
            });
            pageDetails.fields = [countryField];
            options.cipher.identity.country = "Spain";

            const value = await autofillService["generateIdentityFillScript"](
              fillScript,
              pageDetails,
              filledFields,
              options,
            );

            expect(value.script).toContainEqual(["fill_by_opid", countryField.opid, "6"]);
          });
        });
      }
    });
  });

  describe("generateSshKeyFillScript", () => {
    let fillScript: AutofillScript;
    let pageDetails: AutofillPageDetails;
    let filledFields: { [id: string]: AutofillField };
    let options: GenerateFillScriptOptions;

    beforeEach(() => {
      fillScript = createAutofillScriptMock({ script: [] });
      pageDetails = createAutofillPageDetailsMock();
      pageDetails.fields = [];
      filledFields = {};
      options = createGenerateFillScriptOptionsMock();
      options.cipher.name = "My SSH key";
      options.cipher.sshKey = mock<SshKeyView>({
        publicKey: "ssh-ed25519 AAAApublickey comment",
        privateKey: "private",
        keyFingerprint: "SHA256:fingerprint",
      });
    });

    it("returns null if an SSH key is not found within the cipher", () => {
      options.cipher.sshKey = null;

      const value = autofillService["generateSshKeyFillScript"](
        fillScript,
        pageDetails,
        filledFields,
        options,
      );

      expect(value).toBeNull();
    });

    it("fills the public key into a GitHub-shaped key textarea and the name into the title", () => {
      const publicKeyField = createAutofillFieldMock({
        opid: "public-key",
        htmlName: "ssh_key[key]",
        htmlID: "ssh_key_key",
        tagName: "textarea",
        placeholder: "Begins with 'ssh-rsa', 'ssh-ed25519'",
        "label-tag": "Key",
      });
      const titleField = createAutofillFieldMock({
        opid: "title",
        htmlName: "ssh_key[title]",
        htmlID: "ssh_key_title",
        tagName: "input",
        type: "text",
        placeholder: "",
        "label-tag": "Title",
      });
      pageDetails.fields = [publicKeyField, titleField];

      const value = autofillService["generateSshKeyFillScript"](
        fillScript,
        pageDetails,
        filledFields,
        options,
      );

      expect(value.script).toContainEqual([
        "fill_by_opid",
        publicKeyField.opid,
        "ssh-ed25519 AAAApublickey comment",
      ]);
      expect(value.script).toContainEqual(["fill_by_opid", titleField.opid, "My SSH key"]);
    });

    it("matches a GitLab-shaped textarea via the data-supported-algorithms attribute", () => {
      const publicKeyField = createAutofillFieldMock({
        opid: "public-key",
        htmlName: "key[key]",
        htmlID: "key_key",
        tagName: "textarea",
        placeholder: "",
        "label-tag": "Key",
        dataSetValues: 'supportedAlgorithms: ["ssh-rsa","ssh-ed25519"]',
      });
      pageDetails.fields = [publicKeyField];

      const value = autofillService["generateSshKeyFillScript"](
        fillScript,
        pageDetails,
        filledFields,
        options,
      );

      expect(value.script).toContainEqual([
        "fill_by_opid",
        publicKeyField.opid,
        "ssh-ed25519 AAAApublickey comment",
      ]);
    });

    it("does not fill the title when no public key field is present on the page", () => {
      const titleField = createAutofillFieldMock({
        opid: "title",
        htmlName: "ssh_key[title]",
        tagName: "input",
        type: "text",
        placeholder: "",
        "label-tag": "Title",
      });
      pageDetails.fields = [titleField];

      const value = autofillService["generateSshKeyFillScript"](
        fillScript,
        pageDetails,
        filledFields,
        options,
      );

      expect(value.script).toStrictEqual([]);
    });

    it("does not fill single-line key inputs such as api_key", () => {
      const apiKeyField = createAutofillFieldMock({
        opid: "api-key",
        htmlName: "api_key",
        htmlID: "api_key",
        tagName: "input",
        type: "text",
        placeholder: "",
        "label-tag": "API key",
        "label-left": "",
        "label-right": "",
        "label-top": "",
        "label-aria": "",
        title: "",
      });
      pageDetails.fields = [apiKeyField];

      const value = autofillService["generateSshKeyFillScript"](
        fillScript,
        pageDetails,
        filledFields,
        options,
      );

      expect(value.script).toStrictEqual([]);
    });
  });

  describe("isExcludedType", () => {
    it("returns true if the passed type is within the excluded type list", () => {
      const value = AutofillService["isExcludedType"](
        "hidden",
        AutoFillConstants.ExcludedAutofillTypes,
      );

      expect(value).toBe(true);
    });

    it("returns true if the passed type is within the excluded type list", () => {
      const value = AutofillService["isExcludedType"](
        "text",
        AutoFillConstants.ExcludedAutofillTypes,
      );

      expect(value).toBe(false);
    });
  });

  describe("isSearchField", () => {
    it("returns true if the passed field type is 'search'", () => {
      const typedSearchField = createAutofillFieldMock({ type: "search" });
      const value = AutofillService["isSearchField"](typedSearchField);

      expect(value).toBe(true);
    });

    it("returns true if the passed field type is missing and another checked attribute value contains a reference to search", () => {
      const untypedSearchField = createAutofillFieldMock({
        htmlID: "aSearchInput",
        placeholder: null,
        type: null,
        value: null,
      });
      const value = AutofillService["isSearchField"](untypedSearchField);

      expect(value).toBe(true);
    });

    it("returns false if the passed field is not a search field", () => {
      const typedSearchField = createAutofillFieldMock();
      const value = AutofillService["isSearchField"](typedSearchField);

      expect(value).toBe(false);
    });

    it("validates attribute identifiers with mixed camel case and non-alpha characters", () => {
      const attributes: Record<string, boolean> = {
        _$1_go_look: true,
        go_look: true,
        goLook: true,
        go1look: true,
        "go look": true,
        look_go: true,
        findPerson: true,
        query$1: true,
        look_goo: false,
        golook: false,
        lookgo: false,
        logonField: false,
        ego_input: false,
        "Gold Password": false,
        searching_for: false,
        person_finder: false,
      };
      const autofillFieldMocks = Object.keys(attributes).map((key) =>
        createAutofillFieldMock({ htmlID: key }),
      );
      autofillFieldMocks.forEach((field) => {
        const value = AutofillService["isSearchField"](field);
        expect(value).toBe(attributes[field.htmlID]);
      });
    });
  });

  describe("isFieldMatch", () => {
    it("returns true if the passed value is equal to one of the values in the passed options list", () => {
      const passedAttribute = "cc-name";
      const passedOptions = ["cc-name", "cc_full_name"];

      const value = AutofillService["isFieldMatch"](passedAttribute, passedOptions);

      expect(value).toBe(true);
    });

    it("should returns true if the passed options contain a value within the containsOptions list and the passed value partial matches the option", () => {
      const passedAttribute = "cc-name-full";
      const passedOptions = ["cc-name", "cc_full_name"];
      const containsOptions = ["cc-name"];

      const value = AutofillService["isFieldMatch"](
        passedAttribute,
        passedOptions,
        containsOptions,
      );

      expect(value).toBe(true);
    });

    it("returns false if the value is not a partial match to an option found within the containsOption list", () => {
      const passedAttribute = "cc-full-name";
      const passedOptions = ["cc-name", "cc_full_name"];
      const containsOptions = ["cc-name"];

      const value = AutofillService["isFieldMatch"](
        passedAttribute,
        passedOptions,
        containsOptions,
      );

      expect(value).toBe(false);
    });
  });

  describe("makeScriptAction", () => {
    let fillScript: AutofillScript;
    let options: GenerateFillScriptOptions;
    let mockLoginView: any;
    let fillFields: { [key: string]: AutofillField };
    const filledFields = {};

    beforeEach(() => {
      fillScript = createAutofillScriptMock({});
      options = createGenerateFillScriptOptionsMock({});
      mockLoginView = mock<LoginView>() as any;
      options.cipher.login = mockLoginView;
      fillFields = {
        "username-field": createAutofillFieldMock({ opid: "username-field" }),
      };
      jest.spyOn(autofillService as any, "makeScriptActionWithValue");
    });

    it("makes a call to makeScriptActionWithValue using the passed dataProp value", () => {
      const dataProp = "username-field";

      autofillService["makeScriptAction"](
        fillScript,
        options.cipher.login,
        fillFields,
        filledFields,
        dataProp,
      );

      expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
        fillScript,
        mockLoginView[dataProp],
        fillFields[dataProp],
        filledFields,
      );
    });

    it("makes a call to makeScriptActionWithValue using the passed fieldProp value used for fillFields", () => {
      const dataProp = "value";
      const fieldProp = "username-field";

      autofillService["makeScriptAction"](
        fillScript,
        options.cipher.login,
        fillFields,
        filledFields,
        dataProp,
        fieldProp,
      );

      expect(autofillService["makeScriptActionWithValue"]).toHaveBeenCalledWith(
        fillScript,
        mockLoginView[dataProp],
        fillFields[fieldProp],
        filledFields,
      );
    });
  });

  describe("makeScriptActionWithValue", () => {
    let fillScript: AutofillScript;
    let options: GenerateFillScriptOptions;
    let mockLoginView: any;
    let fillFields: { [key: string]: AutofillField };
    const filledFields = {};

    beforeEach(() => {
      fillScript = createAutofillScriptMock({});
      options = createGenerateFillScriptOptionsMock({});
      mockLoginView = mock<LoginView>() as any;
      options.cipher.login = mockLoginView;
      fillFields = {
        "username-field": createAutofillFieldMock({ opid: "username-field" }),
      };
      jest.spyOn(autofillService as any, "makeScriptActionWithValue");
      jest.spyOn(AutofillService, "hasValue");
      jest.spyOn(AutofillService, "fillByOpid");
    });

    it("will not add an autofill action to the fill script if the value does not exist", () => {
      const dataValue = "";

      autofillService["makeScriptActionWithValue"](
        fillScript,
        dataValue,
        fillFields["username-field"],
        filledFields,
      );

      expect(AutofillService.hasValue).toHaveBeenCalledWith(dataValue);
      expect(AutofillService.fillByOpid).not.toHaveBeenCalled();
    });

    it("will not add an autofill action to the fill script if a field is not passed", () => {
      const dataValue = "username";

      autofillService["makeScriptActionWithValue"](fillScript, dataValue, null, filledFields);

      expect(AutofillService.hasValue).toHaveBeenCalledWith(dataValue);
      expect(AutofillService.fillByOpid).not.toHaveBeenCalled();
    });

    it("will add an autofill action to the fill script", () => {
      const dataValue = "username";

      autofillService["makeScriptActionWithValue"](
        fillScript,
        dataValue,
        fillFields["username-field"],
        filledFields,
      );

      expect(AutofillService.hasValue).toHaveBeenCalledWith(dataValue);
      expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
        fillScript,
        fillFields["username-field"],
        dataValue,
      );
    });

    describe("given a autofill field value that indicates the field is a `select` input", () => {
      it("will not add an autofill action to the fill script if the dataValue cannot be found in the select options", () => {
        const dataValue = "username";
        const selectField = createAutofillFieldMock({
          opid: "username-field",
          tagName: "select",
          type: "select-one",
          selectInfo: {
            options: [["User Name", "Some Other Username Value"]],
          },
        });

        autofillService["makeScriptActionWithValue"](
          fillScript,
          dataValue,
          selectField,
          filledFields,
        );

        expect(AutofillService.hasValue).toHaveBeenCalledWith(dataValue);
        expect(AutofillService.fillByOpid).not.toHaveBeenCalled();
      });

      it("will update the data value to the value found in the select options, and add an autofill action to the fill script", () => {
        const dataValue = "username";
        const selectField = createAutofillFieldMock({
          opid: "username-field",
          tagName: "select",
          type: "select-one",
          selectInfo: {
            options: [["username", "Some Other Username Value"]],
          },
        });

        autofillService["makeScriptActionWithValue"](
          fillScript,
          dataValue,
          selectField,
          filledFields,
        );

        expect(AutofillService.hasValue).toHaveBeenCalledWith(dataValue);
        expect(AutofillService.fillByOpid).toHaveBeenCalledWith(
          fillScript,
          selectField,
          "Some Other Username Value",
        );
      });
    });
  });

  describe("loadPasswordFields", () => {
    let pageDetails: AutofillPageDetails;
    let passwordField: AutofillField;

    beforeEach(() => {
      pageDetails = createAutofillPageDetailsMock({});
      passwordField = createAutofillFieldMock({
        opid: "password-field",
        type: "password",
        form: "validFormId",
      });
      jest.spyOn(AutofillService, "forCustomFieldsOnly");
    });

    describe("AutofillService.autoCompleteTypeIncludesToken", () => {
      it("returns true when the token appears among space-separated autocomplete tokens", () => {
        expect(
          AutofillService.autoCompleteTypeIncludesToken(
            "section-login current-password",
            AutoFillConstants.AutocompleteCurrentPassword,
          ),
        ).toBe(true);
      });

      it("is case-insensitive and trims whitespace", () => {
        expect(
          AutofillService.autoCompleteTypeIncludesToken(
            "  Section-Login CURRENT-PASSWORD ",
            AutoFillConstants.AutocompleteCurrentPassword,
          ),
        ).toBe(true);
      });

      it("does not treat a substring inside one token as a match", () => {
        expect(
          AutofillService.autoCompleteTypeIncludesToken(
            "not-new-password-token",
            AutoFillConstants.AutocompleteNewPassword,
          ),
        ).toBe(false);
      });
    });

    it("returns an empty array if passed a field that is a `span` element", () => {
      const customField = createAutofillFieldMock({ tagName: "span" });
      pageDetails.fields = [customField];

      const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

      expect(AutofillService.forCustomFieldsOnly).toHaveBeenCalledWith(customField);
      expect(result).toStrictEqual([]);
    });

    it("returns an empty array if passed a disabled field", () => {
      passwordField.disabled = true;
      pageDetails.fields = [passwordField];

      const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

      expect(result).toStrictEqual([]);
    });

    describe("given a field that is readonly", () => {
      it("returns an empty array if the field cannot be readonly", () => {
        passwordField.readonly = true;
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns the field within an array if the field can be readonly", () => {
        passwordField.readonly = true;
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, true, false, true);

        expect(result).toStrictEqual([passwordField]);
      });
    });

    describe("give a field that is not of type `password`", () => {
      beforeEach(() => {
        passwordField.type = "text";
      });

      it("returns an empty array if the field type is not `text`", () => {
        passwordField.type = "email";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns an empty array if the `htmlID`, `htmlName`, or `placeholder` of the field's values do not include the word `password`", () => {
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns an empty array if the `htmlID` of the field is `null", () => {
        passwordField.htmlID = null;
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns an empty array if the `htmlID` of the field is equal to `onetimepassword`", () => {
        passwordField.htmlID = "onetimepassword";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns the field in an array if the field's htmlID contains the word `password`", () => {
        passwordField.htmlID = "password";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([passwordField]);
      });

      it("returns the an empty array if the field's htmlID contains the words `password` and `captcha`", () => {
        passwordField.htmlID = "inputPasswordCaptcha";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns the field in an array if the field's htmlName contains the word `password`", () => {
        passwordField.htmlName = "password";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([passwordField]);
      });

      it("returns the an empty array if the field's htmlName contains the words `password` and `captcha`", () => {
        passwordField.htmlName = "inputPasswordCaptcha";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns the field in an array if the field's placeholder contains the word `password`", () => {
        passwordField.placeholder = "password";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([passwordField]);
      });

      it("returns the an empty array if the field's placeholder contains the words `password` and `captcha`", () => {
        passwordField.placeholder = "inputPasswordCaptcha";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns the an empty array if any of the field's checked attributed contain the words `captcha` while any other attribute contains the word `password` and no excluded terms", () => {
        passwordField.htmlID = "inputPasswordCaptcha";
        passwordField.htmlName = "captcha";
        passwordField.placeholder = "Enter password";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns the field in an array when autoCompleteType is `current-password`", () => {
        passwordField.autoCompleteType = "current-password";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([passwordField]);
      });

      it("returns the field in an array when autoCompleteType is a space-separated list including `current-password`", () => {
        passwordField.autoCompleteType = "current-password webauthn";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([passwordField]);
      });

      it("returns the field in an array when autoCompleteType is `new-password` and fillNewPassword is true", () => {
        passwordField.autoCompleteType = "new-password";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, true);

        expect(result).toStrictEqual([passwordField]);
      });

      it("returns an empty array when autoCompleteType is `new-password` and fillNewPassword is false", () => {
        passwordField.autoCompleteType = "new-password";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it.each(["label-aria", "label-tag", "label-top"])(
        "returns the field in an array when %s contains the word `password`",
        (attr) => {
          passwordField[attr] = "Password";
          pageDetails.fields = [passwordField];

          const result = AutofillService.loadPasswordFields(
            pageDetails,
            false,
            false,
            false,
            false,
          );

          expect(result).toStrictEqual([passwordField]);
        },
      );

      it("returns the field in an array when htmlName matches the `passwd` token", () => {
        // Gmail-style name attribute. Catches the Gmail case without relying
        // on the English-language aria-label signal.
        passwordField.htmlName = "Passwd";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([passwordField]);
      });

      it("returns the field in an array for a Gmail-shaped password input with Show-password checked", () => {
        // Gmail's password input with "Show password" checked: type flips
        // to text and autocomplete goes to "off", but aria-label and
        // name="Passwd" are stable signals.
        passwordField.htmlName = "Passwd";
        passwordField.autoCompleteType = "off";
        passwordField["label-aria"] = "Enter your password";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([passwordField]);
      });

      it.each([
        ["label-aria", "Password hint"],
        ["label-aria", "Forgot password?"],
        ["label-tag", "Password hint"],
        ["label-tag", "Forgot password?"],
        ["label-top", "Password hint"],
        ["label-top", "Forgot password?"],
      ])("returns an empty array when %s contains an excluded phrase (%s)", (attr, value) => {
        passwordField[attr] = value;
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });
    });

    describe("given a field that is not viewable", () => {
      it("returns an empty array if the field cannot be hidden", () => {
        passwordField.viewable = false;
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns the field within an array if the field can be hidden", () => {
        passwordField.viewable = false;
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, true, false, false, true);

        expect(result).toStrictEqual([passwordField]);
      });
    });

    describe("given a need for the passed to be empty", () => {
      it("returns an empty array if the passed field contains a value that is not null or empty", () => {
        passwordField.value = "Some Password Value";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, true, false);

        expect(result).toStrictEqual([]);
      });

      it("returns the field within an array if the field contains a null value", () => {
        passwordField.value = null;
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, true, false);

        expect(result).toStrictEqual([passwordField]);
      });

      it("returns the field within an array if the field contains an empty value", () => {
        passwordField.value = "";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, true, false);

        expect(result).toStrictEqual([passwordField]);
      });
    });

    describe("change password sibling exclusion, current-password token in same form", () => {
      const formId = "changePasswordForm";

      const passwordTriple = (
        opts: {
          currentAc?: string | null;
          middleAc?: string | null;
          newAc?: string | null;
        } = {},
      ) => {
        const currentAc = opts.currentAc ?? "current-password";
        const middleAc = opts.middleAc !== undefined ? opts.middleAc : "off";
        const newAc = opts.newAc ?? "new-password";
        return [
          createAutofillFieldMock({
            opid: "current-password-field",
            type: "password",
            form: formId,
            autoCompleteType: currentAc,
            elementNumber: 0,
          }),
          createAutofillFieldMock({
            opid: "ambiguous-password",
            type: "password",
            form: formId,
            autoCompleteType: middleAc,
            elementNumber: 1,
          }),
          createAutofillFieldMock({
            opid: "new-password-field",
            type: "password",
            form: formId,
            autoCompleteType: newAc,
            elementNumber: 2,
          }),
        ] as const;
      };

      it.each([
        ["current-password", "off"],
        ["section-login current-password", "off"],
      ] as const)(
        "returns only the current field when it has %s and the middle field autocomplete is %s",
        (currentAc, middleAc) => {
          const triple = passwordTriple({ currentAc, middleAc });
          pageDetails.fields = [...triple];

          const result = AutofillService.loadPasswordFields(
            pageDetails,
            false,
            false,
            false,
            false,
          );

          expect(result).toStrictEqual([triple[0]]);
        },
      );

      it("returns every password field when none expose current-password", () => {
        pageDetails.fields = [0, 1, 2].map((i) =>
          createAutofillFieldMock({
            opid: `pw-${i}`,
            type: "password",
            form: formId,
            autoCompleteType: null,
            elementNumber: i,
          }),
        );

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual(pageDetails.fields);
      });

      it.each([
        {
          label: "password generation",
          fillNewPassword: true,
          inlineMenuFillType: InlineMenuFillTypes.PasswordGeneration,
          wantAll: true,
        },
        {
          label: "fillNewPassword without generation",
          fillNewPassword: true,
          inlineMenuFillType: undefined,
          wantAll: false,
        },
      ])("$label", ({ fillNewPassword, inlineMenuFillType, wantAll }) => {
        const triple = passwordTriple();
        pageDetails.fields = [...triple];

        const result = AutofillService.loadPasswordFields(
          pageDetails,
          false,
          false,
          false,
          fillNewPassword,
          inlineMenuFillType,
        );

        expect(result).toStrictEqual(wantAll ? [...triple] : [triple[0]]);
      });
    });

    it("includes a lone password field with autocomplete off", () => {
      pageDetails.fields = [
        createAutofillFieldMock({
          opid: "lone-password-field",
          type: "password",
          form: "loginForm",
          autoCompleteType: "off",
        }),
      ];

      expect(
        AutofillService.loadPasswordFields(pageDetails, false, false, false, false),
      ).toStrictEqual(pageDetails.fields);
    });

    describe("given a field with a new password", () => {
      beforeEach(() => {
        passwordField.autoCompleteType = "new-password";
      });

      it("returns an empty array if not filling a new password and the autoCompleteType is `new-password`", () => {
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns an empty array if not filling a new password when compound autocomplete includes new-password", () => {
        passwordField.autoCompleteType = "section-account shipping new-password";
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, false);

        expect(result).toStrictEqual([]);
      });

      it("returns the field within an array if filling a new password and the autoCompleteType is `new-password`", () => {
        pageDetails.fields = [passwordField];

        const result = AutofillService.loadPasswordFields(pageDetails, false, false, false, true);

        expect(result).toStrictEqual([passwordField]);
      });
    });
  });

  describe("findUsernameField", () => {
    let pageDetails: AutofillPageDetails;
    let usernameField: AutofillField;
    let passwordField: AutofillField;

    beforeEach(() => {
      pageDetails = createAutofillPageDetailsMock({});
      usernameField = createAutofillFieldMock({
        opid: "username-field",
        type: "text",
        form: "validFormId",
        elementNumber: 0,
      });
      passwordField = createAutofillFieldMock({
        opid: "password-field",
        type: "password",
        form: "validFormId",
        elementNumber: 1,
      });
      pageDetails.fields = [usernameField, passwordField];
      jest.spyOn(AutofillService, "forCustomFieldsOnly");
    });

    it("returns null when passed a field that is a `span` element", () => {
      const field = createAutofillFieldMock({ tagName: "span" });
      pageDetails.fields = [field];

      const result = autofillService["findUsernameField"](pageDetails, field, false, false, false);

      expect(result).toBe(null);
    });

    it("returns null when the passed username field has a larger elementNumber than the passed password field", () => {
      usernameField.elementNumber = 2;

      const result = autofillService["findUsernameField"](
        pageDetails,
        passwordField,
        false,
        false,
        false,
      );

      expect(result).toBe(null);
    });

    it("returns null if the passed username field is disabled", () => {
      usernameField.disabled = true;

      const result = autofillService["findUsernameField"](
        pageDetails,
        passwordField,
        false,
        false,
        false,
      );

      expect(result).toBe(null);
    });

    describe("given a field that is readonly", () => {
      beforeEach(() => {
        usernameField.readonly = true;
      });

      it("returns null if the field cannot be readonly", () => {
        const result = autofillService["findUsernameField"](
          pageDetails,
          passwordField,
          false,
          false,
          false,
        );

        expect(result).toBe(null);
      });

      it("returns the field if the field can be readonly", () => {
        const result = autofillService["findUsernameField"](
          pageDetails,
          passwordField,
          false,
          true,
          false,
        );

        expect(result).toBe(usernameField);
      });
    });

    describe("given a username field that does not contain a form that matches the password field", () => {
      beforeEach(() => {
        usernameField.form = "invalidFormId";
        usernameField.type = "tel";
      });

      it("returns null if the field cannot be without a form", () => {
        const result = autofillService["findUsernameField"](
          pageDetails,
          passwordField,
          false,
          false,
          false,
        );

        expect(result).toBe(null);
      });

      it("returns the field if the username field can be without a form", () => {
        const result = autofillService["findUsernameField"](
          pageDetails,
          passwordField,
          false,
          false,
          true,
        );

        expect(result).toBe(usernameField);
      });
    });

    describe("given a field that is not viewable", () => {
      beforeEach(() => {
        usernameField.viewable = false;
        usernameField.type = "email";
      });

      it("returns null if the field cannot be hidden", () => {
        usernameField.form = "differentFormId";
        const result = autofillService["findUsernameField"](
          pageDetails,
          passwordField,
          false,
          false,
          false,
        );

        expect(result).toBe(null);
      });

      it("returns the field if the username field is in the form", () => {
        const result = autofillService["findUsernameField"](
          pageDetails,
          passwordField,
          false,
          false,
          false,
        );

        expect(result).toBe(usernameField);
      });

      it("returns the field if the field can be hidden", () => {
        const result = autofillService["findUsernameField"](
          pageDetails,
          passwordField,
          true,
          false,
          false,
        );

        expect(result).toBe(usernameField);
      });
    });

    it("returns null if the username field does not have a type of `text`, `email`, or `tel`", () => {
      usernameField.type = "checkbox";

      const result = autofillService["findUsernameField"](
        pageDetails,
        passwordField,
        false,
        false,
        false,
      );

      expect(result).toBe(null);
    });

    it("returns the field in the same form whose attributes most closely describe a username, stopping early at that match", () => {
      const usernameField2 = createAutofillFieldMock({
        opid: "username-field-2",
        type: "text",
        form: "validFormId",
        htmlName: "username",
        elementNumber: 1,
      });
      const usernameField3 = createAutofillFieldMock({
        opid: "username-field-3",
        type: "text",
        form: "validFormId",
        elementNumber: 2,
      });
      passwordField.elementNumber = 3;
      pageDetails.fields = [usernameField, usernameField2, usernameField3, passwordField];

      const result = autofillService["findUsernameField"](
        pageDetails,
        passwordField,
        false,
        false,
        false,
      );

      // usernameField2 matches username keywords and is in the same form, so it is
      // returned early; usernameField3 (which has no username keywords) is never considered.
      expect(result).toBe(usernameField2);
      expect(result).not.toBe(usernameField3);
    });
  });

  describe("findTotpField", () => {
    let pageDetails: AutofillPageDetails;
    let passwordField: AutofillField;
    let totpField: AutofillField;

    beforeEach(() => {
      pageDetails = createAutofillPageDetailsMock({});
      passwordField = createAutofillFieldMock({
        opid: "password-field",
        type: "password",
        form: "validFormId",
        elementNumber: 0,
      });
      totpField = createAutofillFieldMock({
        opid: "totp-field",
        type: "text",
        form: "validFormId",
        htmlName: "totp",
        elementNumber: 1,
      });
      pageDetails.fields = [passwordField, totpField];
      jest.spyOn(AutofillService, "forCustomFieldsOnly");
      jest.spyOn(autofillService as any, "findMatchingFieldIndex");
    });

    it("returns null when passed a field that is a `span` element", () => {
      const field = createAutofillFieldMock({ tagName: "span" });
      pageDetails.fields = [field];

      const result = autofillService["findTotpField"](pageDetails, field, false, false, false);

      expect(AutofillService.forCustomFieldsOnly).toHaveBeenCalledWith(field);
      expect(result).toBe(null);
    });

    it("returns null if the passed totp field is disabled", () => {
      totpField.disabled = true;

      const result = autofillService["findTotpField"](
        pageDetails,
        passwordField,
        false,
        false,
        false,
      );

      expect(result).toBe(null);
    });

    describe("given a field that is readonly", () => {
      beforeEach(() => {
        totpField.readonly = true;
      });

      it("returns null if the field cannot be readonly", () => {
        const result = autofillService["findTotpField"](
          pageDetails,
          passwordField,
          false,
          false,
          false,
        );

        expect(result).toBe(null);
      });

      it("returns the field if the field can be readonly", () => {
        const result = autofillService["findTotpField"](
          pageDetails,
          passwordField,
          false,
          true,
          false,
        );

        expect(result).toBe(totpField);
      });
    });

    describe("given a totp field that does not contain a form that matches the password field", () => {
      beforeEach(() => {
        totpField.form = "invalidFormId";
      });

      it("returns null if the field cannot be without a form", () => {
        const result = autofillService["findTotpField"](
          pageDetails,
          passwordField,
          false,
          false,
          false,
        );

        expect(result).toBe(null);
      });

      it("returns the field if the username field can be without a form", () => {
        const result = autofillService["findTotpField"](
          pageDetails,
          passwordField,
          false,
          false,
          true,
        );

        expect(result).toBe(totpField);
      });
    });

    describe("given a field that is not viewable", () => {
      beforeEach(() => {
        totpField.viewable = false;
        totpField.type = "number";
      });

      it("returns null if the field cannot be hidden", () => {
        const result = autofillService["findTotpField"](
          pageDetails,
          passwordField,
          false,
          false,
          false,
        );

        expect(result).toBe(null);
      });

      it("returns the field if the field can be hidden", () => {
        const result = autofillService["findTotpField"](
          pageDetails,
          passwordField,
          true,
          false,
          false,
        );

        expect(result).toBe(totpField);
      });
    });

    it("returns null if the totp field does not have a type of `text`, or `number`", () => {
      totpField.type = "checkbox";

      const result = autofillService["findTotpField"](
        pageDetails,
        passwordField,
        false,
        false,
        false,
      );

      expect(result).toBe(null);
    });

    it("returns the field if the autoCompleteType is `one-time-code`", () => {
      totpField.autoCompleteType = "one-time-code";
      jest.spyOn(autofillService as any, "findMatchingFieldIndex").mockReturnValueOnce(-1);

      const result = autofillService["findTotpField"](
        pageDetails,
        passwordField,
        false,
        false,
        false,
      );

      expect(result).toBe(totpField);
    });

    it("returns null if the totp field matches excluded TOTP field names via htmlID", () => {
      totpField.htmlID = "recovery-code";

      const result = autofillService["findTotpField"](
        pageDetails,
        passwordField,
        false,
        false,
        false,
      );

      expect(result).toBeNull();
    });

    it("returns null if the totp field matches excluded TOTP field names via htmlName", () => {
      totpField.htmlName = "backup";

      const result = autofillService["findTotpField"](
        pageDetails,
        passwordField,
        false,
        false,
        false,
      );

      expect(result).toBeNull();
    });
  });

  describe("findMatchingFieldIndex", () => {
    beforeEach(() => {
      jest.spyOn(autofillService as any, "fieldPropertyIsMatch");
    });

    it("returns the index of a value that matches a property prefix", () => {
      const attributes = [
        ["htmlID", "id"],
        ["htmlName", "name"],
        ["label-aria", "label"],
        ["label-tag", "label"],
        ["label-right", "label"],
        ["label-left", "label"],
        ["placeholder", "placeholder"],
      ];
      const value = "username";

      attributes.forEach((attribute) => {
        const field = createAutofillFieldMock({ [attribute[0]]: value });

        const result = autofillService["findMatchingFieldIndex"](field, [
          `${attribute[1]}=${value}`,
        ]);

        expect(autofillService["fieldPropertyIsMatch"]).toHaveBeenCalledWith(
          field,
          attribute[0],
          value,
        );
        expect(result).toBe(0);
      });
    });

    it("returns the index of a value that matches a property", () => {
      const attributes = [
        "htmlID",
        "htmlName",
        "label-aria",
        "label-tag",
        "label-right",
        "label-left",
        "placeholder",
      ];
      const value = "username";

      attributes.forEach((attribute) => {
        const field = createAutofillFieldMock({ [attribute]: value });

        const result = autofillService["findMatchingFieldIndex"](field, [value]);

        expect(result).toBe(0);
      });
    });
  });

  describe("fieldPropertyIsPrefixMatch", () => {
    it("returns true if the field contains a property whose value is a match", () => {
      const field = createAutofillFieldMock({ htmlID: "username" });

      const result = autofillService["fieldPropertyIsPrefixMatch"](
        field,
        "htmlID",
        "id=username",
        "id",
      );

      expect(result).toBe(true);
    });

    it("returns false if the field contains a property whose value is not a match", () => {
      const field = createAutofillFieldMock({ htmlID: "username" });

      const result = autofillService["fieldPropertyIsPrefixMatch"](
        field,
        "htmlID",
        "id=some-othername",
        "id",
      );

      expect(result).toBe(false);
    });
  });

  describe("fieldPropertyIsMatch", () => {
    let field: AutofillField;

    beforeEach(() => {
      field = createAutofillFieldMock();
      jest.spyOn(AutofillService, "hasValue");
    });

    it("returns false if the property within the field does not have a value", () => {
      field.htmlID = "";

      const result = autofillService["fieldPropertyIsMatch"](field, "htmlID", "some-value");

      expect(AutofillService.hasValue).toHaveBeenCalledWith("");
      expect(result).toBe(false);
    });

    it("returns true if the property within the field provides a value that is equal to the passed `name`", () => {
      field.htmlID = "some-value";

      const result = autofillService["fieldPropertyIsMatch"](field, "htmlID", "some-value");

      expect(AutofillService.hasValue).toHaveBeenCalledWith("some-value");
      expect(result).toBe(true);
    });

    describe("given a passed `name` value that is expecting a regex check", () => {
      it("returns false if the property within the field fails the `name` regex check", () => {
        field.htmlID = "some-false-value";

        const result = autofillService["fieldPropertyIsMatch"](field, "htmlID", "regex=some-value");

        expect(result).toBe(false);
      });

      it("returns true if the property within the field equals the `name` regex check", () => {
        field.htmlID = "some-value";

        const result = autofillService["fieldPropertyIsMatch"](field, "htmlID", "regex=some-value");

        expect(result).toBe(true);
      });

      it("returns true if the property within the field has a partial match to the `name` regex check", () => {
        field.htmlID = "some-value";

        const result = autofillService["fieldPropertyIsMatch"](field, "htmlID", "regex=value");

        expect(result).toBe(true);
      });

      it("will log an error when the regex triggers a catch block", () => {
        field.htmlID = "some-value";
        jest.spyOn(autofillService["logService"], "error");

        const result = autofillService["fieldPropertyIsMatch"](field, "htmlID", "regex=+");

        expect(autofillService["logService"].error).toHaveBeenCalled();
        expect(result).toBe(false);
      });
    });

    describe("given a passed `name` value that is checking comma separated values", () => {
      it("returns false if the property within the field does not have a value that matches the values within the `name` CSV", () => {
        field.htmlID = "some-false-value";

        const result = autofillService["fieldPropertyIsMatch"](
          field,
          "htmlID",
          "csv=some-value,some-other-value,some-third-value",
        );

        expect(result).toBe(false);
      });

      it("returns true if the property within the field matches a value within the `name` CSV", () => {
        field.htmlID = "some-other-value";

        const result = autofillService["fieldPropertyIsMatch"](
          field,
          "htmlID",
          "csv=some-value,some-other-value,some-third-value",
        );

        expect(result).toBe(true);
      });
    });
  });

  describe("hasValue", () => {
    it("returns false if the passed string is null", () => {
      const result = AutofillService.hasValue(null);

      expect(result).toBe(false);
    });

    it("returns false if the passed string is an empty string", () => {
      const result = AutofillService.hasValue("");

      expect(result).toBe(false);
    });

    it("returns true if the passed string is not null or an empty string", () => {
      const result = AutofillService.hasValue("some-value");

      expect(result).toBe(true);
    });
  });

  describe("setFillScriptForFocus", () => {
    let usernameField: AutofillField;
    let passwordField: AutofillField;
    let filledFields: { [key: string]: AutofillField };
    let fillScript: AutofillScript;

    beforeEach(() => {
      usernameField = createAutofillFieldMock({
        opid: "username-field",
        type: "text",
        form: "validFormId",
        elementNumber: 0,
      });
      passwordField = createAutofillFieldMock({
        opid: "password-field",
        type: "password",
        form: "validFormId",
        elementNumber: 1,
      });
      filledFields = {
        "username-field": usernameField,
        "password-field": passwordField,
      };
      fillScript = createAutofillScriptMock({ script: [] });
    });

    it("returns a fill script with an unmodified actions list if an empty filledFields value is passed", () => {
      const result = AutofillService.setFillScriptForFocus({}, fillScript);

      expect(result.script).toStrictEqual([]);
    });

    it("returns a fill script with the password field prioritized when adding a `focus_by_opid` action", () => {
      const result = AutofillService.setFillScriptForFocus(filledFields, fillScript);

      expect(result.script).toStrictEqual([["focus_by_opid", "password-field"]]);
    });

    it("returns a fill script with the username field if a password field is not present when adding a `focus_by_opid` action", () => {
      delete filledFields["password-field"];

      const result = AutofillService.setFillScriptForFocus(filledFields, fillScript);

      expect(result.script).toStrictEqual([["focus_by_opid", "username-field"]]);
    });
  });

  describe("fillByOpid", () => {
    let usernameField: AutofillField;
    let fillScript: AutofillScript;

    beforeEach(() => {
      usernameField = createAutofillFieldMock({
        opid: "username-field",
        type: "text",
        form: "validFormId",
        elementNumber: 0,
      });
      fillScript = createAutofillScriptMock({ script: [] });
    });

    it("returns a list of fill script actions for the passed field", () => {
      usernameField.maxLength = 5;
      AutofillService.fillByOpid(fillScript, usernameField, "some-long-value");

      expect(fillScript.script).toStrictEqual([
        ["click_on_opid", "username-field"],
        ["focus_by_opid", "username-field"],
        ["fill_by_opid", "username-field", "some-long-value"],
      ]);
    });

    it("returns only the `fill_by_opid` action if the passed field is a `span` element", () => {
      usernameField.tagName = "span";
      AutofillService.fillByOpid(fillScript, usernameField, "some-long-value");

      expect(fillScript.script).toStrictEqual([
        ["fill_by_opid", "username-field", "some-long-value"],
      ]);
    });
  });

  describe("forCustomFieldsOnly", () => {
    it("returns a true value if the passed field has a tag name of `span`", () => {
      const field = createAutofillFieldMock({ tagName: "span" });

      const result = AutofillService.forCustomFieldsOnly(field);

      expect(result).toBe(true);
    });

    it("returns a false value if the passed field does not have a tag name of `span`", () => {
      const field = createAutofillFieldMock({ tagName: "input" });

      const result = AutofillService.forCustomFieldsOnly(field);

      expect(result).toBe(false);
    });
  });

  describe("isDebouncingPasswordRepromptPopout", () => {
    it("returns false and sets up the debounce if a master password reprompt window is not currently opening", () => {
      jest.spyOn(globalThis, "setTimeout");

      const result = autofillService["isDebouncingPasswordRepromptPopout"]();

      expect(result).toBe(false);
      expect(globalThis.setTimeout).toHaveBeenCalledWith(expect.any(Function), 100);
      expect(autofillService["currentlyOpeningPasswordRepromptPopout"]).toBe(true);
    });

    it("returns true if a master password reprompt window is currently opening", () => {
      autofillService["currentlyOpeningPasswordRepromptPopout"] = true;

      const result = autofillService["isDebouncingPasswordRepromptPopout"]();

      expect(result).toBe(true);
    });

    it("resets the currentlyOpeningPasswordRepromptPopout value to false after the debounce has occurred", () => {
      jest.useFakeTimers();

      const result = autofillService["isDebouncingPasswordRepromptPopout"]();
      jest.advanceTimersByTime(100);

      expect(result).toBe(false);
      expect(autofillService["currentlyOpeningPasswordRepromptPopout"]).toBe(false);
    });
  });
});
