import { Dialog as CdkDialog } from "@angular/cdk/dialog";
import { NavigationEnd, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, Observable, of, Subject } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { PasskeyReviewService, PasskeyReviewTarget } from "@bitwarden/common/auth/passkey-review";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DialogService } from "@bitwarden/components";

import { DefaultPasskeyReviewPromptService } from "./default-passkey-review-prompt.service";
import { PasskeyReviewNavigationService } from "./passkey-review-navigation.service";
import {
  PasskeyReviewPromptComponent,
  PasskeyReviewPromptResult,
} from "./passkey-review-prompt.component";

const userId = "user-id" as UserId;

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("DefaultPasskeyReviewPromptService", () => {
  let accountService: FakeAccountService;
  let authService: MockProxy<AuthService>;
  let syncService: MockProxy<SyncService>;
  let configService: MockProxy<ConfigService>;
  let passkeyReviewService: MockProxy<PasskeyReviewService>;
  let navigationService: MockProxy<PasskeyReviewNavigationService>;
  let dialogService: MockProxy<DialogService>;
  let cdkDialog: { afterAllClosed: Observable<void> };
  let logService: MockProxy<LogService>;
  let router: MockProxy<Router>;

  let routerEvents$: Subject<NavigationEnd>;
  let authStatus$: BehaviorSubject<AuthenticationStatus>;
  let featureFlag$: BehaviorSubject<boolean>;
  let dialogClosed$: Subject<PasskeyReviewPromptResult | undefined>;
  let openSpy: jest.SpyInstance;

  beforeEach(() => {
    accountService = mockAccountServiceWith(userId);
    authService = mock<AuthService>();
    syncService = mock<SyncService>();
    configService = mock<ConfigService>();
    passkeyReviewService = mock<PasskeyReviewService>();
    navigationService = mock<PasskeyReviewNavigationService>();
    dialogService = mock<DialogService>();
    cdkDialog = { afterAllClosed: of(undefined) };
    logService = mock<LogService>();
    router = mock<Router>();

    routerEvents$ = new Subject<NavigationEnd>();
    authStatus$ = new BehaviorSubject<AuthenticationStatus>(AuthenticationStatus.Unlocked);
    featureFlag$ = new BehaviorSubject<boolean>(true);
    dialogClosed$ = new Subject<PasskeyReviewPromptResult | undefined>();

    Object.defineProperty(router, "events", { value: routerEvents$ });
    authService.authStatusFor$.mockReturnValue(authStatus$);
    syncService.lastSync$.mockReturnValue(of(new Date()));
    configService.getFeatureFlag$.mockImplementation((flag) =>
      flag === FeatureFlag.PM48413_WebAuthnCredentialNotice ? featureFlag$ : of(false),
    );
    passkeyReviewService.getReviewTarget.mockResolvedValue(PasskeyReviewTarget.Login);

    openSpy = jest.spyOn(PasskeyReviewPromptComponent, "open").mockReturnValue({
      closed: dialogClosed$,
    } as unknown as DialogRef<PasskeyReviewPromptResult>);

    new DefaultPasskeyReviewPromptService(
      accountService,
      authService,
      syncService,
      configService,
      passkeyReviewService,
      navigationService,
      dialogService,
      cdkDialog as unknown as CdkDialog,
      logService,
      router,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function navigateTo(url: string) {
    routerEvents$.next(new NavigationEnd(1, url, url));
    await flushPromises();
  }

  async function closeDialog(result: PasskeyReviewPromptResult | undefined) {
    dialogClosed$.next(result);
    dialogClosed$.complete();
    await flushPromises();
  }

  it.each(["/vault", "/tabs/vault", "/vault?organizationId=org-id"])(
    "prompts on %s",
    async (url) => {
      await navigateTo(url);

      expect(openSpy).toHaveBeenCalledWith(dialogService);
    },
  );

  it.each(["/tabs/current", "/settings/security", "/lock"])("does not check on %s", async (url) => {
    await navigateTo(url);

    expect(passkeyReviewService.getReviewTarget).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("does not check when the feature flag is off", async () => {
    featureFlag$.next(false);

    await navigateTo("/vault");

    expect(passkeyReviewService.getReviewTarget).not.toHaveBeenCalled();
  });

  it("does not check when the user is locked", async () => {
    authStatus$.next(AuthenticationStatus.Locked);

    await navigateTo("/vault");

    expect(passkeyReviewService.getReviewTarget).not.toHaveBeenCalled();
  });

  it("does not prompt when no passkeys need review", async () => {
    passkeyReviewService.getReviewTarget.mockResolvedValue(null);

    await navigateTo("/vault");

    expect(passkeyReviewService.getReviewTarget).toHaveBeenCalledWith(userId);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it.each([PasskeyReviewTarget.Login, PasskeyReviewTarget.TwoFactor])(
    "opens the %s management page when the user chooses to review",
    async (target) => {
      passkeyReviewService.getReviewTarget.mockResolvedValue(target);
      await navigateTo("/vault");

      await closeDialog(PasskeyReviewPromptResult.Review);

      expect(navigationService.openManagementPage).toHaveBeenCalledWith(target);
      expect(passkeyReviewService.remindLater).not.toHaveBeenCalled();
    },
  );

  it("saves a reminder when the user chooses to be reminded later", async () => {
    await navigateTo("/vault");

    await closeDialog(PasskeyReviewPromptResult.RemindLater);

    expect(passkeyReviewService.remindLater).toHaveBeenCalledWith(userId);
    expect(navigationService.openManagementPage).not.toHaveBeenCalled();
  });

  it("saves nothing when the dialog closes without a choice", async () => {
    await navigateTo("/vault");

    await closeDialog(undefined);

    expect(passkeyReviewService.remindLater).not.toHaveBeenCalled();
    expect(navigationService.openManagementPage).not.toHaveBeenCalled();
  });

  it("ignores new triggers while the prompt is open", async () => {
    await navigateTo("/vault");
    await navigateTo("/vault");

    expect(passkeyReviewService.getReviewTarget).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledTimes(1);
  });

  describe("when another dialog is open", () => {
    let afterAllClosed$: Subject<void>;

    beforeEach(() => {
      afterAllClosed$ = new Subject<void>();
      cdkDialog.afterAllClosed = afterAllClosed$;
    });

    it("waits for the other dialog to close", async () => {
      await navigateTo("/vault");
      expect(openSpy).not.toHaveBeenCalled();

      afterAllClosed$.next();
      await flushPromises();

      expect(openSpy).toHaveBeenCalled();
    });

    it("does not prompt if the user locked while waiting", async () => {
      await navigateTo("/vault");

      authStatus$.next(AuthenticationStatus.Locked);
      afterAllClosed$.next();
      await flushPromises();

      expect(openSpy).not.toHaveBeenCalled();
    });
  });

  it("logs an error and does not prompt when the check fails", async () => {
    passkeyReviewService.getReviewTarget.mockRejectedValue(new Error("failed"));

    await navigateTo("/vault");

    expect(logService.error).toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
  });
});
