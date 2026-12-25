import { CommonModule } from "@angular/common";
import { Component, EventEmitter, Inject, OnDestroy, OnInit, Output } from "@angular/core";
import { ReactiveFormsModule, FormsModule } from "@angular/forms";
import { ActivatedRoute } from "@angular/router";
import { firstValueFrom, Subject, takeUntil } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { WINDOW } from "@bitwarden/angular/services/injection-tokens";
import { TwoFactorProviderType } from "@bitwarden/common/auth/enums/two-factor-provider-type";
import { TwoFactorService } from "@bitwarden/common/auth/two-factor";
import { WebAuthnIFrame } from "@bitwarden/common/auth/webauthn-iframe";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import {
  DialogModule,
  ButtonModule,
  LinkModule,
  TypographyModule,
  FormFieldModule,
  AsyncActionsModule,
  IconModule,
  ToastService,
} from "@bitwarden/components";

import { TwoFactorAuthWebAuthnComponentService } from "./two-factor-auth-webauthn-component.service";

export interface WebAuthnResult {
  token: string;
  remember?: boolean;
}

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-two-factor-auth-webauthn",
  templateUrl: "two-factor-auth-webauthn.component.html",
  imports: [
    CommonModule,
    JslibModule,
    DialogModule,
    ButtonModule,
    LinkModule,
    TypographyModule,
    ReactiveFormsModule,
    FormFieldModule,
    AsyncActionsModule,
    FormsModule,
    IconModule,
  ],
  providers: [],
})
export class TwoFactorAuthWebAuthnComponent implements OnInit, OnDestroy {
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-output-emitter-ref
  @Output() webAuthnResultEmitter = new EventEmitter<WebAuthnResult>();
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-output-emitter-ref
  @Output() webAuthnInNewTabEmitter = new EventEmitter<boolean>();

  webAuthnReady = false;
  webAuthnNewTab = false;
  webAuthnInSystemBrowser = false;
  webAuthnSupported = false;
  webAuthnIframe: WebAuthnIFrame | undefined = undefined;
  private destroy$ = new Subject<void>();
  private systemBrowserChallenge: string | undefined;

  constructor(
    protected i18nService: I18nService,
    protected platformUtilsService: PlatformUtilsService,
    @Inject(WINDOW) protected win: Window,
    protected environmentService: EnvironmentService,
    protected twoFactorService: TwoFactorService,
    protected route: ActivatedRoute,
    private toastService: ToastService,
    private twoFactorAuthWebAuthnComponentService: TwoFactorAuthWebAuthnComponentService,
    private logService: LogService,
  ) {
    this.webAuthnSupported = this.platformUtilsService.supportsWebAuthn(win);
    this.webAuthnNewTab = this.twoFactorAuthWebAuthnComponentService.shouldOpenWebAuthnInNewTab();
    this.webAuthnInSystemBrowser =
      this.twoFactorAuthWebAuthnComponentService.shouldUseSystemBrowser();
  }

  async ngOnInit(): Promise<void> {
    this.webAuthnInNewTabEmitter.emit(this.webAuthnNewTab);

    if (this.webAuthnInSystemBrowser) {
      this.listenForSystemBrowserResult();
      return;
    }

    if (this.webAuthnNewTab && this.route.snapshot.paramMap.has("webAuthnResponse")) {
      this.submitWebAuthnNewTabResponse();
    } else {
      await this.buildWebAuthnIFrame();
    }
  }

  private listenForSystemBrowserResult() {
    this.twoFactorAuthWebAuthnComponentService
      .listenForSystemBrowserResult$()
      .pipe(takeUntil(this.destroy$))
      .subscribe(({ token }) => {
        if (this.systemBrowserChallenge == null) {
          return;
        }
        if (token != null && !this.matchesSystemBrowserChallenge(token)) {
          return;
        }

        this.systemBrowserChallenge = undefined;
        if (token != null) {
          this.webAuthnResultEmitter.emit({ token });
        } else {
          this.handleWebAuthnError("System browser WebAuthn was canceled or timed out.");
        }
      });
  }

  async launchSystemBrowser() {
    const providers = await this.twoFactorService.getProviders();
    if (!this.webAuthnInSystemBrowser) {
      return;
    }
    const data: unknown = providers?.get(TwoFactorProviderType.WebAuthn);

    if (
      data == null ||
      typeof data !== "object" ||
      !("challenge" in data) ||
      typeof data.challenge !== "string" ||
      !data.challenge
    ) {
      this.logService.error("No WebAuthn challenge found. Unable to authenticate with WebAuthn.");
      return;
    }

    this.systemBrowserChallenge = Utils.fromB64toUrlB64(data.challenge);
    try {
      await this.twoFactorAuthWebAuthnComponentService.launchSystemBrowser(data);
    } catch {
      this.systemBrowserChallenge = undefined;
      this.handleWebAuthnError("Unable to open the system browser for WebAuthn.");
    }
  }

  async useSecurityKeyInApp() {
    this.systemBrowserChallenge = undefined;
    this.webAuthnInSystemBrowser = false;
    await this.buildWebAuthnIFrame();
  }

  private matchesSystemBrowserChallenge(token: string): boolean {
    // A previous tab can return after a new two-step login has already started.
    try {
      const assertion = JSON.parse(token) as { response?: { clientDataJson?: string } };
      const clientDataJson = assertion.response?.clientDataJson;
      if (typeof clientDataJson !== "string") {
        return false;
      }

      const clientData = JSON.parse(Utils.fromUrlB64ToUtf8(clientDataJson)) as {
        type?: string;
        challenge?: string;
      };
      return (
        clientData.type === "webauthn.get" &&
        typeof clientData.challenge === "string" &&
        Utils.fromB64toUrlB64(clientData.challenge) === this.systemBrowserChallenge
      );
    } catch {
      return false;
    }
  }

  private handleWebAuthnError(error: string | undefined) {
    this.logService.error("WebAuthn error: ", error);

    this.toastService.showToast({
      variant: "error",
      title: this.i18nService.t("errorOccurred"),
      message: this.i18nService.t("webauthnCancelOrTimeout"),
    });
  }

  private submitWebAuthnNewTabResponse() {
    const webAuthnNewTabResponse = this.route.snapshot.paramMap.get("webAuthnResponse");
    const remember = this.route.snapshot.paramMap.get("remember") === "true";

    if (webAuthnNewTabResponse != null) {
      this.webAuthnResultEmitter.emit({
        token: webAuthnNewTabResponse,
        remember,
      });
    }
  }

  private async buildWebAuthnIFrame() {
    if (this.win != null && this.webAuthnSupported) {
      const env = await firstValueFrom(this.environmentService.environment$);
      const webVaultUrl = env.getWebVaultUrl();
      this.webAuthnIframe = new WebAuthnIFrame(
        this.win,
        webVaultUrl,
        this.webAuthnNewTab,
        this.platformUtilsService,
        this.i18nService,
        (token: string) => {
          this.webAuthnResultEmitter.emit({ token });
        },
        (error: string) => {
          this.handleWebAuthnError(error);
        },
        (info: string) => {
          if (info === "ready") {
            this.webAuthnReady = true;
          }
        },
      );

      if (!this.webAuthnNewTab) {
        setTimeout(async () => {
          await this.authWebAuthn();
        }, 500);
      }
    }
  }

  ngOnDestroy(): void {
    this.webAuthnInSystemBrowser = false;
    this.systemBrowserChallenge = undefined;
    this.destroy$.next();
    this.destroy$.complete();
    this.cleanupWebAuthnIframe();
  }

  async authWebAuthn() {
    const providers = await this.twoFactorService.getProviders();

    if (providers == null) {
      this.logService.error("No 2FA providers found. Unable to authenticate with WebAuthn.");
      return;
    }

    const providerData = providers?.get(TwoFactorProviderType.WebAuthn);

    if (!this.webAuthnSupported || this.webAuthnIframe == null) {
      return;
    }

    this.webAuthnIframe.init(providerData);
  }

  private cleanupWebAuthnIframe() {
    if (this.webAuthnIframe != null) {
      this.webAuthnIframe.stop();
      this.webAuthnIframe.cleanup();
    }
  }
}
