// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Component, DestroyRef, inject, NgZone, OnDestroy, OnInit } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router } from "@angular/router";
import { filter, firstValueFrom, lastValueFrom, map, of, Subject, takeUntil, timeout } from "rxjs";

import { AccountDeletionDialogService } from "@bitwarden/angular/auth/account-deletion";
import { AuthRoute } from "@bitwarden/angular/auth/constants";
import { FingerprintDialogComponent } from "@bitwarden/angular/auth/fingerprint-dialog";
import { LoginApprovalDialogComponent } from "@bitwarden/angular/auth/login-approval";
import { DeviceTrustToastService } from "@bitwarden/angular/auth/services/device-trust-toast.service.abstraction";
import { PremiumCheckoutReturnService } from "@bitwarden/angular/billing/services/premium-checkout-return.service";
import { DocumentLangSetter } from "@bitwarden/angular/platform/i18n";
import { ModalService } from "@bitwarden/angular/services/modal.service";
import {
  AuthRequestServiceAbstraction,
  UserDecryptionOptionsServiceAbstraction,
} from "@bitwarden/auth/common";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthRequestAnsweringService } from "@bitwarden/common/auth/abstractions/auth-request-answering/auth-request-answering.service.abstraction";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { SsoLoginServiceAbstraction } from "@bitwarden/common/auth/abstractions/sso-login.service.abstraction";
import { TokenService } from "@bitwarden/common/auth/abstractions/token.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { AccountSwitcherService } from "@bitwarden/common/auth/account-switcher";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { LogoutReason } from "@bitwarden/common/auth/logout";
import { getOptionalUserId, getUserId } from "@bitwarden/common/auth/services/account.service";
import { PendingAuthRequestsStateService } from "@bitwarden/common/auth/services/auth-request-answering/pending-auth-requests.state";
import { DESKTOP_SSO_CALLBACK } from "@bitwarden/common/auth/sso-login";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { EventUploadService } from "@bitwarden/common/dirt/event-logs";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { ProcessReloadServiceAbstraction } from "@bitwarden/common/key-management/process-reload";
import {
  VaultTimeout,
  VaultTimeoutAction,
  VaultTimeoutSettingsService,
  VaultTimeoutStringType,
} from "@bitwarden/common/key-management/vault-timeout";
import { BroadcasterService } from "@bitwarden/common/platform/abstractions/broadcaster.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { StateService } from "@bitwarden/common/platform/abstractions/state.service";
import { SystemService } from "@bitwarden/common/platform/abstractions/system.service";
import { ServerNotificationsService } from "@bitwarden/common/platform/server-notifications";
import { StateEventRunnerService } from "@bitwarden/common/platform/state";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { InternalFolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { DialogRef, DialogService, ToastOptions, ToastService } from "@bitwarden/components";
import { CredentialGeneratorHistoryDialogComponent } from "@bitwarden/generator-components";
import { KeyService, BiometricStateService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { LegacyCompatKeyService } from "@bitwarden/legacy-crypto";
import { TroubleshootingDialogComponent } from "@bitwarden/logging-angular";
import { LockService, LockSource } from "@bitwarden/unlock";
import { AddEditFolderDialogComponent, AddEditFolderDialogResult } from "@bitwarden/vault";

import { DeviceManagementDialogComponent } from "../auth/device-management/device-management-dialog.component";
import { ChangePasswordDialogComponent } from "../auth/password-management/change-password-dialog.component";
import { MenuAccount, MenuUpdateRequest } from "../main/menu/menu.updater";
import { isAllowedNotificationRoute } from "../platform/notification-routes";
import { SSO_COOKIE_VENDOR_CALLBACK_COMMAND } from "../platform/services/server-communication-config/server-communication-config-platform-api.service";

import { SettingsDialogComponent } from "./accounts/settings-dialog.component";
import { ExportDesktopComponent } from "./tools/export/export-desktop.component";
import { CredentialGeneratorComponent } from "./tools/generator/credential-generator.component";
import { ImportDesktopComponent } from "./tools/import/import-desktop.component";

const BroadcasterSubscriptionId = "AppComponent";
const IdleTimeout = 60000 * 10; // 10 minutes
const SyncInterval = 6 * 60 * 60 * 1000; // 6 hours

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-root",
  styles: [],
  host: {
    "[class.vfo1]": "vfo1Enabled()",
  },
  templateUrl: "app.component.html",
  standalone: false,
})
export class AppComponent implements OnInit, OnDestroy {
  showHeader$ = this.accountService.showHeader$;
  loading = false;

  private lastActivity: Date = null;
  private idleTimer: number = null;
  private isIdle = false;
  private activeUserId: UserId = null;
  /** A notification's route, held while locked so it opens after the next unlock. */
  private pendingNotificationRoute: string | null = null;
  private activeSimpleDialog: DialogRef<boolean> = null;
  private processingPendingAuthRequests = false;
  private shouldRerunAuthRequestProcessing = false;

  private destroy$ = new Subject<void>();

  private accountCleanUpInProgress: { [userId: string]: boolean } = {};

  private readonly premiumCheckoutReturnService = inject(PremiumCheckoutReturnService);

  constructor(
    private broadcasterService: BroadcasterService,
    private folderService: InternalFolderService,
    private syncService: SyncService,
    private cipherService: CipherService,
    private authService: AuthService,
    private router: Router,
    private toastService: ToastService,
    private i18nService: I18nService,
    private ngZone: NgZone,
    private vaultTimeoutSettingsService: VaultTimeoutSettingsService,
    private keyService: KeyService,
    private legacyCompatKeyService: LegacyCompatKeyService,
    private logService: LogService,
    private messagingService: MessagingService,
    private notificationsService: ServerNotificationsService,
    private platformUtilsService: PlatformUtilsService,
    private systemService: SystemService,
    private processReloadService: ProcessReloadServiceAbstraction,
    private stateService: StateService,
    private eventUploadService: EventUploadService,
    private modalService: ModalService,
    private userVerificationService: UserVerificationService,
    private configService: ConfigService,
    private dialogService: DialogService,
    private biometricStateService: BiometricStateService,
    private stateEventRunnerService: StateEventRunnerService,
    private accountService: AccountService,
    private deviceTrustToastService: DeviceTrustToastService,
    private userDecryptionOptionsService: UserDecryptionOptionsServiceAbstraction,
    private readonly destroyRef: DestroyRef,
    private readonly documentLangSetter: DocumentLangSetter,
    private restrictedItemTypesService: RestrictedItemTypesService,
    private pinService: PinServiceAbstraction,
    private readonly tokenService: TokenService,
    private readonly lockService: LockService,
    private premiumUpgradePromptService: PremiumUpgradePromptService,
    private pendingAuthRequestsState: PendingAuthRequestsStateService,
    private authRequestService: AuthRequestServiceAbstraction,
    private authRequestAnsweringService: AuthRequestAnsweringService,
    private ssoLoginService: SsoLoginServiceAbstraction,
    private accountDeletionDialogService: AccountDeletionDialogService,
    private billingAccountProfileStateService: BillingAccountProfileStateService,
    private accountSwitcherService: AccountSwitcherService,
  ) {
    this.deviceTrustToastService.setupListeners$.pipe(takeUntilDestroyed()).subscribe();

    const langSubscription = this.documentLangSetter.start();
    this.destroyRef.onDestroy(() => langSubscription.unsubscribe());
  }

  // remove when VFO1 flag is removed
  protected readonly vfo1Enabled = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.VFO1Foundation),
    { initialValue: false },
  );

  ngOnInit() {
    this.accountService.activeAccount$.pipe(takeUntil(this.destroy$)).subscribe((account) => {
      this.activeUserId = account?.id;
    });

    this.authRequestAnsweringService.setupUnlockListenersForProcessingAuthRequests(this.destroy$);

    this.ngZone.runOutsideAngular(() => {
      setTimeout(async () => {
        await this.updateAppMenu();
      }, 1000);

      window.ontouchstart = () => this.recordActivity();
      window.onmousedown = () => this.recordActivity();
      window.onscroll = () => this.recordActivity();
      window.onkeypress = () => this.recordActivity();
    });

    /// ############ DEPRECATED ############
    /// Please do not use the AppComponent to send events between services.
    ///
    /// Services that depends on other services, should do so through Dependency Injection
    /// and subscribe to events through that service observable.
    ///
    this.broadcasterService.subscribe(BroadcasterSubscriptionId, async (message: any) => {
      // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
      // eslint-disable-next-line @typescript-eslint/no-floating-promises
      this.ngZone.run(async () => {
        switch (message.command) {
          case "loggedIn":
          case "unlocked":
            await this.openPendingNotificationRoute();
            // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            this.recordActivity();
            // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            this.updateAppMenu();
            break;
          case "loggedOut":
            this.pendingNotificationRoute = null;
            this.modalService.closeAll();
            // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            this.updateAppMenu();
            await this.systemService.clearPendingClipboard();
            break;
          case "authBlocked":
            // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            this.router.navigate(["login"]);
            break;
          case "logout":
            this.loading = message.userId == null || message.userId === this.activeUserId;
            await this.logOut(message.logoutReason, message.userId);
            this.loading = false;
            break;
          case "lockVault":
            await this.lockService.lock(message.userId ?? this.activeUserId, LockSource.Manual);
            break;
          case "lockAllVaults": {
            await this.lockService.lockAll(LockSource.Manual);
            break;
          }
          case "locked":
            this.modalService.closeAll();
            if (
              message.userId == null ||
              message.userId ===
                (await firstValueFrom(this.accountService.activeAccount$.pipe(map((a) => a?.id))))
            ) {
              await this.router.navigate(["lock"]);
            }
            await this.updateAppMenu();
            await this.systemService.clearPendingClipboard();
            break;
          case "reloadProcess":
            ipc.platform.reloadProcess();
            break;
          case "syncStarted":
            break;
          case "syncCompleted":
            if (message.successfully) {
              // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
              // eslint-disable-next-line @typescript-eslint/no-floating-promises
              this.updateAppMenu();
              await this.configService.ensureConfigFetched();
            }
            break;
          case "openSettings": {
            SettingsDialogComponent.open(this.dialogService);
            break;
          }
          case "openTroubleshootingDialog":
            TroubleshootingDialogComponent.open(this.dialogService);
            break;
          case "openPremium":
            await this.premiumUpgradePromptService.promptForPremium();
            break;
          case "openChangePasswordDialog":
            this.dialogService.open(ChangePasswordDialogComponent);
            break;
          case "openDevicesDialog":
            this.dialogService.open(DeviceManagementDialogComponent);
            break;
          case "showFingerprintPhrase": {
            const activeUserId = await firstValueFrom(
              getUserId(this.accountService.activeAccount$),
            );
            const publicKey = await firstValueFrom(this.keyService.userPublicKey$(activeUserId));
            if (publicKey == null) {
              this.logService.error(
                "[AppComponent] No public key available for the user: " +
                  activeUserId +
                  " fingerprint can't be displayed.",
              );
            } else {
              const fingerprint = await this.legacyCompatKeyService.getFingerprint(
                activeUserId,
                publicKey,
              );
              const dialogRef = FingerprintDialogComponent.open(this.dialogService, {
                fingerprint,
              });
              await firstValueFrom(dialogRef.closed);
            }
            break;
          }
          case "deleteAccount":
            await this.deleteAccount();
            break;
          case "openPasswordHistory":
            await this.openGeneratorHistory();
            break;
          case "showToast":
            this.toastService._showToast(message);
            break;
          case "copiedToClipboard":
            if (!message.clearing) {
              // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
              // eslint-disable-next-line @typescript-eslint/no-floating-promises
              this.systemService.clearClipboard(message.clipboardValue, message.clearMs);
            }
            break;
          case "ssoCallback": {
            const storedState = await this.ssoLoginService.getSsoState();
            const storedVerifier = await this.ssoLoginService.getCodeVerifier();

            if (!storedState || !storedVerifier) {
              this.logService.warning(
                "[App Component] SSO callback rejected: no active SSO flow in progress",
              );
              break;
            }

            const storedStatePrefix = storedState.split("_identifier=")[0];
            const receivedStatePrefix = (message.state ?? "").split("_identifier=")[0];

            if (storedStatePrefix !== receivedStatePrefix) {
              this.logService.warning("[App Component] SSO callback rejected: state mismatch");
              break;
            }

            const queryParams = {
              code: message.code,
              state: message.state,
              redirectUri: message.redirectUri ?? DESKTOP_SSO_CALLBACK,
            };
            // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            this.router.navigate(["sso"], {
              queryParams: queryParams,
            });
            break;
          }
          case "emailVerificationRequired": {
            const emailVerificationConfirmed = await this.dialogService.openSimpleDialog({
              title: { key: "emailVerificationRequired" },
              content: { key: "emailVerificationRequiredDesc" },
              acceptButtonText: { key: "learnMore" },
              type: "info",
            });
            if (emailVerificationConfirmed) {
              this.platformUtilsService.launchUri(
                "https://bitwarden.com/help/create-bitwarden-account/",
              );
            }
            break;
          }
          case "syncVault":
            try {
              await this.syncService.fullSync(true, true);
              this.platformUtilsService.showToast(
                "success",
                null,
                this.i18nService.t("syncingComplete"),
              );
            } catch {
              this.platformUtilsService.showToast(
                "error",
                null,
                this.i18nService.t("syncingFailed"),
              );
            }
            break;
          case "checkSyncVault":
            try {
              const lastSync = await this.syncService.getLastSync();
              let lastSyncAgo = SyncInterval + 1;
              if (lastSync != null) {
                lastSyncAgo = new Date().getTime() - lastSync.getTime();
              }

              if (lastSyncAgo >= SyncInterval) {
                await this.syncService.fullSync(false);
              }
            } catch (e) {
              this.logService.error(e);
            }
            this.messagingService.send("scheduleNextSync");
            break;
          case "windowIsFocused": {
            if (message.windowIsFocused !== true) {
              break;
            }
            try {
              const userId = await firstValueFrom(
                getOptionalUserId(this.accountService.activeAccount$),
              );
              if (userId != null) {
                await this.premiumCheckoutReturnService.handleReturn(userId);
              }
            } catch (e) {
              this.logService.error("Failed to handle the return from premium checkout", e);
            }
            break;
          }
          case "importVault":
            if (await this.configService.getFeatureFlag(FeatureFlag.ImportUpgrade)) {
              await this.router.navigate(["/import"]);
            } else {
              await this.dialogService.open(ImportDesktopComponent);
            }
            break;
          case "exportVault":
            await this.dialogService.open(ExportDesktopComponent);
            break;
          case "newLogin":
            this.routeToVault("add", CipherType.Login);
            break;
          case "newCard":
            this.routeToVault("add", CipherType.Card);
            break;
          case "newIdentity":
            this.routeToVault("add", CipherType.Identity);
            break;
          case "newSecureNote":
            this.routeToVault("add", CipherType.SecureNote);
            break;
          case "newSshKey":
            this.routeToVault("add", CipherType.SshKey);
            break;
          default:
            break;
          case "newFolder":
            await this.addFolder();
            break;
          case "openGenerator":
            await this.openGenerator();
            break;
          case "convertAccountToKeyConnector":
            // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            this.router.navigate(["/remove-password"]);
            break;
          case "switchAccount": {
            if (message.userId == null) {
              this.logService.error("'switchAccount' message received without userId.");
              return;
            }

            await this.accountService.switchAccount(message.userId);

            const authStatus = await this.authService.getAuthStatus(message.userId);
            if (authStatus === AuthenticationStatus.Locked) {
              this.modalService.closeAll();

              // We only have to handle TDE lock on "switchAccount" message scenarios but not normal
              // lock scenarios since the user will have always decrypted the vault at least once in those cases.
              const tdeEnabled = await firstValueFrom(
                this.userDecryptionOptionsService
                  .userDecryptionOptionsById$(message.userId)
                  .pipe(map((decryptionOptions) => decryptionOptions?.trustedDeviceOption != null)),
              );

              const everHadUserKey = await firstValueFrom(
                this.keyService.everHadUserKey$(message.userId),
              );
              if (tdeEnabled && !everHadUserKey) {
                await this.router.navigate(["login-initiated"]);
              } else {
                await this.router.navigate(["lock"]);
              }
            } else if (authStatus === AuthenticationStatus.LoggedOut) {
              this.modalService.closeAll();
              // A logged-out account has nothing to sync and cannot open the vault. Leave `loading`
              // untouched: toggling it re-creates the router outlet, which remounts every routed
              // component and re-runs its initialization.
              await this.router.navigate(["login"]);
            } else {
              this.messagingService.send("unlocked");
              this.loading = true;
              await this.syncService.fullSync(false);
              // Force reload to ensure route guards are activated
              await this.router.navigate(["vault"], { onSameUrlNavigation: "reload" });
              // Clear loading after navigating to avoid flickering the previous route
              this.loading = false;
            }
            this.messagingService.send("finishSwitchAccount");
            break;
          }
          case "systemSuspended":
            await this.checkForSystemTimeout(VaultTimeoutStringType.OnSleep);
            break;
          case "systemLocked":
            await this.checkForSystemTimeout(VaultTimeoutStringType.OnLocked);
            break;
          case "systemIdle":
            await this.checkForSystemTimeout(VaultTimeoutStringType.OnIdle);
            break;
          case "openLoginApproval":
            if (this.processingPendingAuthRequests) {
              // If an "openLoginApproval" message is received while we are currently processing other
              // auth requests, then set a flag so we remember to process that new auth request
              this.shouldRerunAuthRequestProcessing = true;
              return;
            }

            /**
             * This do/while loop allows us to:
             * - a) call processPendingAuthRequests() once on "openLoginApproval"
             * - b) remember to re-call processPendingAuthRequests() if another "openLoginApproval" was
             *      received while we were processing the original auth requests
             */
            do {
              this.shouldRerunAuthRequestProcessing = false;

              try {
                await this.processPendingAuthRequests();
              } catch (error) {
                this.logService.error(`Error processing pending auth requests: ${error}`);
                this.shouldRerunAuthRequestProcessing = false; // Reset flag to prevent infinite loop on persistent errors
              }
              // If an "openLoginApproval" message was received while processPendingAuthRequests() was running, then
              // shouldRerunAuthRequestProcessing will have been set to true
            } while (this.shouldRerunAuthRequestProcessing);
            break;
          case "redrawMenu":
            await this.updateAppMenu();
            break;
          case "deepLink":
            this.processDeepLink(message.urlString);
            break;
          case "launchUri":
            this.platformUtilsService.launchUri(message.url);
            break;
          case "navigateToRoute":
            await this.openNotificationRoute(message.route);
            break;
        }
      });
    });

    void this.resolveActiveAccount();
  }

  /**
   * Opens the page a clicked system notification asked for. The main process has already checked
   * the route; it is checked again here, since this is what navigates. A locked or logged-out app
   * keeps it until the user is in.
   */
  private async openNotificationRoute(route: unknown) {
    if (!isAllowedNotificationRoute(route)) {
      this.logService.error("'navigateToRoute' message received with a disallowed route.");
      return;
    }
    if (!(await this.isActiveUserUnlocked())) {
      this.pendingNotificationRoute = route;
      return;
    }
    this.pendingNotificationRoute = null;
    await this.router.navigateByUrl(route);
  }

  private async openPendingNotificationRoute() {
    const route = this.pendingNotificationRoute;
    if (route != null && (await this.isActiveUserUnlocked())) {
      this.pendingNotificationRoute = null;
      await this.waitForPostUnlockNavigation();
      await this.router.navigateByUrl(route);
    }
  }

  /**
   * The lock and login pages broadcast the unlock and then navigate on to the vault. A route opened
   * before that navigation lands is replaced by it, so wait for the app to leave those pages first.
   * Gives up after a few seconds rather than hold the route forever.
   */
  private async waitForPostUnlockNavigation(): Promise<void> {
    if (!this.isUnlockPage(this.router.url)) {
      return;
    }
    await firstValueFrom(
      this.router.events.pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        filter((e) => !this.isUnlockPage(e.urlAfterRedirects)),
        timeout({ first: 5000, with: () => of(null) }),
      ),
      { defaultValue: null },
    );
  }

  private isUnlockPage(url: string): boolean {
    const path = url.split(/[?#]/)[0].replace(/^\//, "");
    return path === "lock" || path === "" || Object.values(AuthRoute).some((r) => path === r);
  }

  private async isActiveUserUnlocked(): Promise<boolean> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(map((a) => a?.id)));
    return (
      userId != null &&
      (await this.authService.getAuthStatus(userId)) === AuthenticationStatus.Unlocked
    );
  }

  /**
   * Replaces a logged-out active account with a switchable one, or clears it. Accounts whose
   * tokens live only in memory are logged out after every launch and process reload, so this
   * runs once per renderer load.
   *
   * It must run after the message handler subscribes, and it must navigate: a process reload
   * restores the previous route, so the root route's redirect guard does not choose the page.
   * Sending `switchAccount` reuses that handler's routing and sync.
   */
  private async resolveActiveAccount() {
    try {
      const resolution = await this.accountSwitcherService.resolveActiveAccount();
      if (resolution.action === "switch") {
        this.messagingService.send("switchAccount", { userId: resolution.targetUserId });
      } else if (resolution.action === "clear") {
        await this.accountService.switchAccount(null);
        await this.router.navigate(["login"]);
      }
    } catch (e) {
      this.logService.error("Failed to resolve the active account on load", e);
    }
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    this.broadcasterService.unsubscribe(BroadcasterSubscriptionId);
  }

  async addFolder() {
    this.modalService.closeAll();

    const dialogRef = AddEditFolderDialogComponent.open(this.dialogService);
    const result = await lastValueFrom(dialogRef.closed);
    if (result === AddEditFolderDialogResult.Created) {
      await this.syncService.fullSync(false);
    }
  }

  async openGenerator() {
    await this.dialogService.open(CredentialGeneratorComponent);
    return;
  }

  async openGeneratorHistory() {
    await this.dialogService.open(CredentialGeneratorHistoryDialogComponent);
    return;
  }

  private async updateAppMenu() {
    let updateRequest: MenuUpdateRequest;
    const stateAccounts = await firstValueFrom(this.accountService.accounts$);

    if (stateAccounts == null || Object.keys(stateAccounts).length < 1) {
      updateRequest = {
        accounts: null,
        activeUserId: null,
        restrictedCipherTypes: null,
      };
    } else {
      const accounts: { [userId: string]: MenuAccount } = {};
      for (const i in stateAccounts) {
        const userId = i as UserId;
        if (
          i != null &&
          userId != null &&
          !this.isAccountCleanUpInProgress(userId) // skip accounts that are being cleaned up
        ) {
          const availableTimeoutActions = await firstValueFrom(
            this.vaultTimeoutSettingsService.availableVaultTimeoutActions$(userId),
          );

          const authStatus = await firstValueFrom(this.authService.authStatusFor$(userId));
          accounts[userId] = {
            isAuthenticated: authStatus >= AuthenticationStatus.Locked,
            isLocked: authStatus === AuthenticationStatus.Locked,
            isLockable: availableTimeoutActions.includes(VaultTimeoutAction.Lock),
            email: stateAccounts[userId].email,
            userId: userId,
            hasMasterPassword: await this.userVerificationService.hasMasterPassword(userId),
            hasPremium: await firstValueFrom(
              this.billingAccountProfileStateService.hasPremiumFromAnySource$(userId),
            ),
            // TODO: PM-34438 - remove desktopAddDevices flag read and MenuAccount field population
            desktopAddDevices: await firstValueFrom(
              this.configService.getFeatureFlag$(FeatureFlag.PM34210_DesktopAddDevices),
            ),
            // TODO: PM-34580 - remove pm32009NewItemTypes flag read and MenuAccount field population
            pm32009NewItemTypes: await firstValueFrom(
              this.configService.getFeatureFlag$(FeatureFlag.PM32009NewItemTypes),
            ),
          };
        }
      }
      updateRequest = {
        accounts: accounts,
        activeUserId: await firstValueFrom(
          this.accountService.activeAccount$.pipe(map((a) => a?.id)),
        ),
        restrictedCipherTypes: (
          await firstValueFrom(this.restrictedItemTypesService.restricted$)
        ).map((restrictedItems) => restrictedItems.cipherType),
      };
    }

    this.messagingService.send("updateAppMenu", { updateRequest: updateRequest });
  }

  private async displayLogoutReason(logoutReason: LogoutReason) {
    let toastOptions: ToastOptions;

    switch (logoutReason) {
      case "invalidSecurityStamp":
      case "sessionExpired": {
        toastOptions = {
          variant: "warning",
          title: this.i18nService.t("loggedOut"),
          message: this.i18nService.t("loginExpired"),
        };
        break;
      }
      // We don't expect these scenarios to be common, but we want the user to
      // understand why they are being logged out before a process reload.
      case "accessTokenUnableToBeDecrypted": {
        // Don't create multiple dialogs if this fires multiple times
        if (this.activeSimpleDialog) {
          // Let the caller of this function listen for the dialog to close
          return firstValueFrom(this.activeSimpleDialog.closed);
        }

        this.activeSimpleDialog = this.dialogService.openSimpleDialogRef({
          title: { key: "loggedOut" },
          content: { key: "accessTokenUnableToBeDecrypted" },
          acceptButtonText: { key: "ok" },
          cancelButtonText: null,
          type: "danger",
        });

        await firstValueFrom(this.activeSimpleDialog.closed);
        this.activeSimpleDialog = null;

        break;
      }
      case "refreshTokenSecureStorageRetrievalFailure": {
        // Don't create multiple dialogs if this fires multiple times
        if (this.activeSimpleDialog) {
          // Let the caller of this function listen for the dialog to close
          return firstValueFrom(this.activeSimpleDialog.closed);
        }

        this.activeSimpleDialog = this.dialogService.openSimpleDialogRef({
          title: { key: "loggedOut" },
          content: { key: "refreshTokenSecureStorageRetrievalFailure" },
          acceptButtonText: { key: "ok" },
          cancelButtonText: null,
          type: "danger",
        });

        await firstValueFrom(this.activeSimpleDialog.closed);
        this.activeSimpleDialog = null;

        break;
      }
    }

    if (toastOptions) {
      this.toastService.showToast(toastOptions);
    }
  }

  // TODO: PM-21212 - consolidate the logic of this method into the new LogoutService
  // (requires creating a desktop specific implementation of the LogoutService)
  // Even though the userId parameter is no longer optional doesn't mean a message couldn't be
  // passing null-ish values to us.
  private async logOut(logoutReason: LogoutReason, userId: UserId) {
    // Desktop logout paths bypass DefaultLogoutService (see PM-21212 TODO above),
    // so the log line that lives there is mirrored here to cover every caller.
    this.logService.info("Logging out user %s for reason: %s", userId, logoutReason);
    await this.displayLogoutReason(logoutReason);

    const activeUserId = await firstValueFrom(
      this.accountService.activeAccount$.pipe(map((a) => a?.id)),
    );

    const userBeingLoggedOut = userId ?? activeUserId;

    // Mark account as being cleaned up so that the updateAppMenu logic (executed on syncCompleted)
    // doesn't attempt to update a user that is being logged out as we will manually
    // call updateAppMenu when the logout is complete.
    this.startAccountCleanUp(userBeingLoggedOut);

    const nextUpAccount =
      activeUserId === userBeingLoggedOut
        ? await firstValueFrom(this.accountSwitcherService.nextSwitchableAccount$) // We'll need to switch accounts
        : null;

    try {
      // HACK: We shouldn't wait for authentication status to change here but instead subscribe to the
      // authentication status to do various actions.
      const logoutPromise = firstValueFrom(
        this.authService.authStatusFor$(userBeingLoggedOut).pipe(
          filter((authenticationStatus) => authenticationStatus === AuthenticationStatus.LoggedOut),
          timeout({
            first: 5_000,
            with: () => {
              throw new Error(
                "The logout process did not complete in a reasonable amount of time.",
              );
            },
          }),
        ),
      );

      // Provide the userId of the user to upload events for
      await this.eventUploadService.uploadEvents(userBeingLoggedOut);

      await this.cipherService.clear(userBeingLoggedOut);
      await this.folderService.clear(userBeingLoggedOut);
      await this.biometricStateService.logout(userBeingLoggedOut);
      await this.pinService.logout(userBeingLoggedOut);

      await this.keyService.clearKeys(userBeingLoggedOut);

      await this.stateEventRunnerService.handleEvent("logout", userBeingLoggedOut);

      await this.stateService.clean({ userId: userBeingLoggedOut });
      await this.tokenService.clearTokens(userBeingLoggedOut);
      await this.accountService.clean(userBeingLoggedOut);

      // HACK: Wait for the user logging outs authentication status to transition to LoggedOut
      await logoutPromise;
    } finally {
      this.finishAccountCleanUp(userBeingLoggedOut);
    }

    // We only need to change the display at all if the account being looked at is the one
    // being logged out. If it was a background account, no need to do anything.
    if (userBeingLoggedOut === activeUserId) {
      if (nextUpAccount != null) {
        this.messagingService.send("switchAccount", { userId: nextUpAccount.id });
      } else {
        // We don't have another user to switch to, bring them to the login page so they
        // can sign into a user.
        await this.accountService.switchAccount(null);
        void this.router.navigate(["login"]);
      }
    }

    // This must come last otherwise the logout will prematurely trigger
    // a process reload before all the state service user data can be cleaned up
    this.authService.logOut(async () => {
      // Wipe the current process to clear active secrets in memory.
      await this.processReloadService.reloadProcess();
    }, userBeingLoggedOut);
  }

  private async recordActivity() {
    if (this.activeUserId == null) {
      return;
    }

    const now = new Date();
    if (this.lastActivity != null && now.getTime() - this.lastActivity.getTime() < 250) {
      return;
    }

    this.lastActivity = now;
    await this.accountService.setAccountActivity(this.activeUserId, now);

    // Idle states
    if (this.isIdle) {
      this.isIdle = false;
      this.idleStateChanged();
    }
    if (this.idleTimer != null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.idleTimer = window.setTimeout(() => {
      if (!this.isIdle) {
        this.isIdle = true;
        this.idleStateChanged();
      }
    }, IdleTimeout);
  }

  private idleStateChanged() {
    if (this.isIdle) {
      this.notificationsService.disconnectFromInactivity();
    } else {
      this.notificationsService.reconnectFromActivity();
    }
  }

  private routeToVault(action: string, cipherType: CipherType) {
    if (!this.router.url.includes("vault")) {
      // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
      // eslint-disable-next-line @typescript-eslint/no-floating-promises
      this.router.navigate(["/vault"], {
        queryParams: {
          action: action,
          addType: cipherType,
        },
        replaceUrl: true,
      });
    }
  }

  private async checkForSystemTimeout(timeout: VaultTimeout): Promise<void> {
    const accounts = await firstValueFrom(this.accountService.accounts$);
    for (const userId in accounts) {
      if (userId == null) {
        continue;
      }
      // Skip if vault timeout is suppressed by shared unlock
      if (await this.vaultTimeoutSettingsService.isVaultTimeoutSuppressed(userId as UserId)) {
        continue;
      }

      const options = await this.getVaultTimeoutOptions(userId);
      if (options[0] === timeout) {
        options[1] === "logOut"
          ? await this.logOut("vaultTimeout", userId as UserId)
          : await this.lockService.lock(userId as UserId, LockSource.VaultTimeout);
      }
    }
  }

  private async getVaultTimeoutOptions(userId: string): Promise<[VaultTimeout, string]> {
    const timeout = await firstValueFrom(
      this.vaultTimeoutSettingsService.getVaultTimeoutByUserId$(userId),
    );
    const action = await firstValueFrom(
      this.vaultTimeoutSettingsService.getVaultTimeoutActionByUserId$(userId),
    );
    return [timeout, action];
  }

  // Mark an account's clean up as started
  private startAccountCleanUp(userId: string): void {
    this.accountCleanUpInProgress[userId] = true;
  }

  // Mark an account's clean up as finished
  private finishAccountCleanUp(userId: string): void {
    this.accountCleanUpInProgress[userId] = false;
  }

  // Check if an account's clean up is in progress
  private isAccountCleanUpInProgress(userId: string): boolean {
    return this.accountCleanUpInProgress[userId] === true;
  }

  // Process the sso callback links
  private processDeepLink(urlString: string) {
    // Handle SSO cookie vendor callback
    if (urlString.indexOf("bitwarden://sso-cookie-vendor") === 0) {
      this.messagingService.send(SSO_COOKIE_VENDOR_CALLBACK_COMMAND, { urlString });
      return;
    }

    const url = new URL(urlString);
    const code = url.searchParams.get("code");
    const receivedState = url.searchParams.get("state");
    let message = "";

    if (code === null) {
      return;
    }

    if (urlString.indexOf("bitwarden://duo-callback") === 0) {
      message = "duoCallback";
    } else if (receivedState === null) {
      return;
    }

    if (urlString.indexOf("bitwarden://import-callback-lp") === 0) {
      message = "importCallbackLastPass";
    } else if (urlString.indexOf(DESKTOP_SSO_CALLBACK) === 0) {
      message = "ssoCallback";
    }

    this.messagingService.send(message, { code: code, state: receivedState });
  }

  private async deleteAccount() {
    await this.accountDeletionDialogService.openDeleteAccountFlow();
  }

  private async processPendingAuthRequests() {
    this.processingPendingAuthRequests = true;

    try {
      // Always query server for all pending requests and open a dialog for each
      const pendingList = await firstValueFrom(this.authRequestService.getPendingAuthRequests$());

      if (Array.isArray(pendingList) && pendingList.length > 0) {
        const respondedIds = new Set<string>();

        for (const req of pendingList) {
          if (req?.id == null) {
            continue;
          }

          const dialogRef = LoginApprovalDialogComponent.open(this.dialogService, {
            notificationId: req.id,
          });

          const result = await firstValueFrom(dialogRef.closed);

          if (result !== undefined && typeof result === "boolean") {
            respondedIds.add(req.id);

            if (respondedIds.size === pendingList.length && this.activeUserId != null) {
              await this.pendingAuthRequestsState.clear(this.activeUserId);
            }
          }
        }
      }
    } finally {
      this.processingPendingAuthRequests = false;
    }
  }
}
