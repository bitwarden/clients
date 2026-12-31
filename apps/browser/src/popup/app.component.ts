// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  inject,
  NgZone,
  OnDestroy,
  OnInit,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router, RouterOutlet } from "@angular/router";
import {
  catchError,
  concatMap,
  filter,
  firstValueFrom,
  map,
  of,
  Subject,
  takeUntil,
  tap,
  timeout,
} from "rxjs";

import { LoginApprovalDialogComponent } from "@bitwarden/angular/auth/login-approval/login-approval-dialog.component";
import { DeviceTrustToastService } from "@bitwarden/angular/auth/services/device-trust-toast.service.abstraction";
import { PremiumCheckoutReturnService } from "@bitwarden/angular/billing/services/premium-checkout-return.service";
import { DocumentLangSetter } from "@bitwarden/angular/platform/i18n";
import {
  AuthRequestServiceAbstraction,
  UserDecryptionOptionsServiceAbstraction,
} from "@bitwarden/auth/common";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthRequestAnsweringService } from "@bitwarden/common/auth/abstractions/auth-request-answering/auth-request-answering.service.abstraction";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { TokenService } from "@bitwarden/common/auth/abstractions/token.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { LogoutReason } from "@bitwarden/common/auth/logout";
import { getOptionalUserId } from "@bitwarden/common/auth/services/account.service";
import { PendingAuthRequestsStateService } from "@bitwarden/common/auth/services/auth-request-answering/pending-auth-requests.state";
import { AnimationControlService } from "@bitwarden/common/platform/abstractions/animation-control.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { MessageListener } from "@bitwarden/common/platform/messaging";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import {
  DialogService,
  SimpleDialogOptions,
  ToastOptions,
  ToastService,
} from "@bitwarden/components";
import { BiometricsService, BiometricStateService, KeyService } from "@bitwarden/key-management";

import BrowserPopupUtils from "../platform/browser/browser-popup-utils";
import { PopupCompactModeService } from "../platform/popup/layout/popup-compact-mode.service";
import { PopupSizeService } from "../platform/popup/layout/popup-size.service";
import { initPopupClosedListener } from "../platform/services/popup-view-cache-background.service";
import { VaultTimeoutNoticeService } from "../tools/services/vault-timeout-notice.service";

import { routerTransition } from "./app-routing.animations";

/**
 * How long a "locked" message waits for the popup to see its user become active. The
 * background switches accounts, then sends "locked", which can arrive first.
 */
const ACTIVE_USER_SYNC_TIMEOUT_MS = 1_000;

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-root",
  styles: [],
  animations: [routerTransition],
  templateUrl: "app.component.html",
  standalone: false,
})
export class AppComponent implements OnInit, OnDestroy {
  private compactModeService = inject(PopupCompactModeService);
  private sdkService = inject(SdkService);
  private readonly premiumCheckoutReturnService = inject(PremiumCheckoutReturnService);
  private readonly vaultTimeoutNoticeService = inject(VaultTimeoutNoticeService);

  private lastActivity: Date;
  private activeUserId: UserId;
  private routerAnimations = false;
  private processingPendingAuthRequests = false;
  private shouldRerunAuthRequestProcessing = false;

  private destroy$ = new Subject<void>();

  // Show a warning if the SDK is not available.
  protected showSdkWarning = this.sdkService.client$.pipe(
    map(() => false),
    catchError(() => of(true)),
  );

  constructor(
    private authService: AuthService,
    private i18nService: I18nService,
    private router: Router,
    private readonly tokenService: TokenService,
    private cipherService: CipherService,
    private changeDetectorRef: ChangeDetectorRef,
    private ngZone: NgZone,
    private platformUtilsService: PlatformUtilsService,
    private dialogService: DialogService,
    private messageListener: MessageListener,
    private toastService: ToastService,
    private accountService: AccountService,
    private animationControlService: AnimationControlService,
    private biometricStateService: BiometricStateService,
    private biometricsService: BiometricsService,
    private deviceTrustToastService: DeviceTrustToastService,
    private userDecryptionOptionsService: UserDecryptionOptionsServiceAbstraction,
    private keyService: KeyService,
    private readonly destroyRef: DestroyRef,
    private readonly documentLangSetter: DocumentLangSetter,
    private popupSizeService: PopupSizeService,
    private logService: LogService,
    private authRequestService: AuthRequestServiceAbstraction,
    private pendingAuthRequestsState: PendingAuthRequestsStateService,
    private authRequestAnsweringService: AuthRequestAnsweringService,
  ) {
    this.deviceTrustToastService.setupListeners$.pipe(takeUntilDestroyed()).subscribe();

    const langSubscription = this.documentLangSetter.start();
    this.destroyRef.onDestroy(() => langSubscription.unsubscribe());
  }

  async ngOnInit() {
    initPopupClosedListener();

    this.compactModeService.init();
    await this.popupSizeService.setHeight();

    this.accountService.activeAccount$.pipe(takeUntil(this.destroy$)).subscribe((account) => {
      this.activeUserId = account?.id;
    });

    await this.handleCheckoutReturn();
    if (BrowserPopupUtils.inPopup(window)) {
      await this.showVaultTimeoutNotice();
    }
    window.addEventListener("focus", this.onWindowFocus);
    if (BrowserPopupUtils.inExtensionTab(window)) {
      document.addEventListener("visibilitychange", this.onTabVisibilityChange);
      window.addEventListener("blur", this.onTabBlur);
    }

    this.authRequestAnsweringService.setupUnlockListenersForProcessingAuthRequests(this.destroy$);

    this.authService.activeAccountStatus$
      .pipe(
        filter((status) => status === AuthenticationStatus.Unlocked),
        concatMap(async () => {
          await this.recordActivity();
        }),
        takeUntil(this.destroy$),
      )
      .subscribe();

    this.ngZone.runOutsideAngular(() => {
      window.onmousedown = () => this.recordActivity();
      window.ontouchstart = () => this.recordActivity();
      window.onclick = () => this.recordActivity();
      window.onscroll = () => this.recordActivity();
      window.onkeypress = () => this.recordActivity();
    });

    this.messageListener.allMessages$
      .pipe(
        tap(async (msg: any) => {
          if (msg.command === "doneLoggingOut") {
            // TODO: PM-8544 - why do we call logout in the popup after receiving the doneLoggingOut message? Hasn't this already completed logout?
            this.authService.logOut(async () => {
              if (msg.logoutReason) {
                await this.displayLogoutReason(msg.logoutReason);
              }
            });
            this.changeDetectorRef.detectChanges();
          } else if (msg.command === "authBlocked" || msg.command === "goHome") {
            await this.router.navigate(["login"]);
          } else if (msg.command === "locked") {
            if (msg.userId == null) {
              this.logService.error("'locked' message received without userId.");
              return;
            }

            if (!(await this.becomesActiveUser(msg.userId))) {
              this.logService.error(
                `'locked' message received with userId ${msg.userId} but active userId is ${this.activeUserId}.`,
              );
              return;
            }

            await this.biometricsService.setShouldAutopromptNow(false);

            // When user is locked, normally we can just send them the lock screen.
            // However, for account switching scenarios, we need to consider the TDE lock state.
            const tdeEnabled = await firstValueFrom(
              this.userDecryptionOptionsService
                .userDecryptionOptionsById$(msg.userId)
                .pipe(map((decryptionOptions) => decryptionOptions?.trustedDeviceOption != null)),
            );

            const everHadUserKey = await firstValueFrom(
              this.keyService.everHadUserKey$(msg.userId),
            );
            if (tdeEnabled && !everHadUserKey) {
              await this.router.navigate(["login-initiated"]);
              return;
            }

            await this.router.navigate(["lock"]);
          } else if (msg.command === "openLoginApproval") {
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
          } else if (msg.command === "showDialog") {
            // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            this.showDialog(msg);
          } else if (msg.command === "showToast") {
            this.toastService._showToast(msg);
          } else if (msg.command === "reloadProcess") {
            if (this.platformUtilsService.isSafari()) {
              window.setTimeout(async () => {
                await this.biometricStateService.updateLastProcessReload();
                window.location.reload();
              }, 2000);
            } else {
              // On Chromium-based browsers (Chrome, Vivaldi, etc.), `chrome.runtime.reload()` invalidates extension contexts before the view can close naturally.
              // Popouts also need closing because they survive the runtime reload and strand the user on broken states.
              await BrowserPopupUtils.closeCurrentPopupOrPopout(window);
            }
          } else if (msg.command === "reloadExtension") {
            // The background reloads the extension after this message. Close this popup/popout
            // first so the runtime reload doesn't strand it with an invalidated context.
            await BrowserPopupUtils.closeCurrentPopupOrPopout(window);
          } else if (msg.command === "reloadPopup") {
            // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            this.router.navigate(["/"]);
          } else if (msg.command === "convertAccountToKeyConnector") {
            // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            this.router.navigate(["/remove-password"]);
          }
        }),
        takeUntil(this.destroy$),
      )
      .subscribe();

    // eslint-disable-next-line rxjs/no-async-subscribe
    this.router.events.pipe(takeUntil(this.destroy$)).subscribe(async (event) => {
      if (event instanceof NavigationEnd) {
        const url = event.urlAfterRedirects || event.url || "";
        if (url.startsWith("/tabs/")) {
          await this.cipherService.setAddEditCipherInfo(null, this.activeUserId);
        }
        (window as any).previousPopupUrl = url;

        // Clear route direction after animation (400ms)
        if ((window as any).routeDirection != null) {
          window.setTimeout(() => {
            (window as any).routeDirection = null;
          }, 400);
        }
      }
    });

    this.animationControlService.enableRoutingAnimation$
      .pipe(takeUntil(this.destroy$))
      .subscribe((state) => {
        this.routerAnimations = state;
      });
  }

  /**
   * Whether `userId` is, or within a moment becomes, the popup's active user. Switching to a
   * locked account sends "locked" right after the switch, which can reach the popup before
   * its active account updates. Messages for other users, e.g. from lock all, resolve false.
   */
  private async becomesActiveUser(userId: UserId): Promise<boolean> {
    return await firstValueFrom(
      this.accountService.activeAccount$.pipe(
        filter((account) => account?.id === userId),
        map(() => true),
        timeout({ first: ACTIVE_USER_SYNC_TIMEOUT_MS, with: () => of(false) }),
      ),
    );
  }

  ngOnDestroy(): void {
    window.removeEventListener("focus", this.onWindowFocus);
    document.removeEventListener("visibilitychange", this.onTabVisibilityChange);
    window.removeEventListener("blur", this.onTabBlur);
    this.destroy$.next();
    this.destroy$.complete();
  }

  private readonly onWindowFocus = (): void => {
    void this.handleCheckoutReturn();
  };

  // The timeout counts from the last activity, so mark the moment the user switches away.
  private readonly onTabVisibilityChange = (): void => {
    if (document.hidden) {
      void this.recordActivity();
    }
  };

  // Switching to another app hides nothing, so visibilitychange does not fire.
  private readonly onTabBlur = (): void => {
    void this.recordActivity();
  };

  private async showVaultTimeoutNotice(): Promise<void> {
    try {
      const userId = await firstValueFrom(getOptionalUserId(this.accountService.activeAccount$));
      const status =
        userId == null ? null : await firstValueFrom(this.authService.activeAccountStatus$);

      const action = await this.vaultTimeoutNoticeService.take({ userId, status });
      if (action == null) {
        return;
      }

      this.toastService.showToast({
        variant: "error",
        message: this.i18nService.t(
          action === "lock" ? "importSessionTimedOutLock" : "importSessionTimedOutLogout",
        ),
      });
    } catch {
      // The notice is a courtesy; it must not stop the popup from starting.
    }
  }

  private async handleCheckoutReturn(): Promise<void> {
    try {
      const userId = await firstValueFrom(getOptionalUserId(this.accountService.activeAccount$));
      if (userId == null) {
        return;
      }
      await this.premiumCheckoutReturnService.handleReturn(userId);
    } catch (e) {
      this.logService.error("Failed to handle the return from premium checkout", e);
    }
  }

  getRouteElevation(outlet: RouterOutlet) {
    if (!this.routerAnimations) {
      return;
    }

    return outlet.activatedRouteData.elevation;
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
  }

  private showToast(msg: any) {
    this.platformUtilsService.showToast(msg.type, msg.title, msg.text, msg.options);
  }

  private async showDialog(msg: SimpleDialogOptions) {
    await this.dialogService.openSimpleDialog(msg);
  }

  // Displaying toasts isn't super useful on the popup due to the reloads we do.
  // However, it is visible for a moment on the FF sidebar logout.
  private async displayLogoutReason(logoutReason: LogoutReason) {
    let toastOptions: ToastOptions | null = null;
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
    }

    if (toastOptions == null) {
      // We don't have anything to show for this particular reason
      return;
    }

    this.toastService.showToast(toastOptions);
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
