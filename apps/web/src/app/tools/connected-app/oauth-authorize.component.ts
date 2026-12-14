import { ChangeDetectorRef, Component, OnInit } from "@angular/core";
import { FormControl, Validators } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { firstValueFrom } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ConnectedAppType } from "@bitwarden/common/tools/connected-app/models/connected-app-type";
import { ConnectedAppService } from "@bitwarden/common/tools/connected-app/services/connected-app.service.abstraction";
import { AvatarComponent, SpinnerLockupComponent } from "@bitwarden/components";

import { SharedModule } from "../../shared";

import { AuthorizeContext, OAuthBrokerApiService } from "./services/oauth-broker-api.service";
import { OAuthBrokerStateService } from "./services/oauth-broker-state.service";
import { getOAuthPartnerLogo, OAuthPartnerLogo } from "./services/oauth-partner-logos";

/**
 * "Login with Bitwarden" consent screen. Identity redirects a pre-registered partner's
 * `/connect/authorize` request here (hash route `/#/oauth/authorize?returnUrl=...`). The user must be
 * authenticated (route guards) so the master-password-derived user key is available to wrap the PSK.
 *
 * On approval it: (1) generates the plaintext agent-access PSK, (2) wraps it under the user key and
 * stores the ciphertext via `POST /connected-apps`, (3) records consent via the API (which mints a
 * single-use token), and (4) navigates to Identity's consent callback, which grants consent and
 * resumes the authorize request — issuing the code to the registered `redirect_uri` (the completion
 * page). The plaintext PSK never leaves the client and is never sent to the Bitwarden server.
 */
// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  imports: [SharedModule, AvatarComponent, SpinnerLockupComponent],
  templateUrl: "oauth-authorize.component.html",
})
export class OAuthAuthorizeComponent implements OnInit {
  protected loading = true;
  protected submitting = false;
  protected consentFailed = false;
  protected context?: AuthorizeContext;
  protected logoFailed = false;

  protected readonly account$ = this.accountService.activeAccount$;

  /** User-chosen name for the connection; defaults to the partner's name once the context loads. */
  protected nameControl = new FormControl<string>("", {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(200)],
  });

  /** The `returnUrl` of the pending authorize request, from Identity's login redirect. */
  private returnUrl = "";
  /** The OAuth `state`, parsed out of `returnUrl` (Identity does not pass it as a top-level param). */
  private state = "";

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private brokerApiService: OAuthBrokerApiService,
    private brokerStateService: OAuthBrokerStateService,
    private connectedAppService: ConnectedAppService,
    private accountService: AccountService,
    private i18nService: I18nService,
    private changeDetectorRef: ChangeDetectorRef,
  ) {}

  async ngOnInit(): Promise<void> {
    try {
      const params = await firstValueFrom(this.route.queryParams);
      this.returnUrl = params.returnUrl ?? "";
      this.state = this.parseState(this.returnUrl);
      this.context = await this.brokerApiService.getAuthorizeContext(this.returnUrl);
      this.nameControl.setValue(this.context.clientName ?? "");
    } catch {
      this.context = undefined;
    } finally {
      this.loading = false;
      // getAuthorizeContext uses native fetch, which can resolve outside Angular's zone, so force a
      // change-detection pass to render the resolved consent state.
      this.changeDetectorRef.detectChanges();
    }
  }

  /** Bundled logo for the registered partner, or null to show the initials avatar. */
  protected get partnerLogo(): OAuthPartnerLogo | null {
    return this.logoFailed ? null : getOAuthPartnerLogo(this.context?.clientId);
  }

  /** Maps a raw OIDC scope to a friendly, localized description, falling back to the raw value. */
  protected scopeLabel(scope: string): string {
    const key = {
      openid: "loginWithBitwardenScopeOpenid",
      profile: "loginWithBitwardenScopeProfile",
      email: "loginWithBitwardenScopeEmail",
    }[scope];
    return key != null ? this.i18nService.t(key) : scope;
  }

  /** Extracts the `state` value from the embedded authorize query inside `returnUrl`. */
  private parseState(returnUrl: string): string {
    const queryIndex = returnUrl.indexOf("?");
    if (queryIndex < 0) {
      return "";
    }
    return new URLSearchParams(returnUrl.substring(queryIndex + 1)).get("state") ?? "";
  }

  async approve(): Promise<void> {
    if (this.context == null || this.submitting) {
      return;
    }
    this.nameControl.markAsTouched();
    if (this.nameControl.invalid) {
      return;
    }
    this.consentFailed = false;
    this.submitting = true;
    // Id of the connection once it has been persisted, so a later failure can roll it back.
    let createdConnectionId: string | undefined;
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    try {
      // Record consent first (mints a single-use token). This persists nothing, so an auth failure
      // here cannot orphan a connection. No PSK is sent.
      const { token } = await this.brokerApiService.postConsent(this.returnUrl);

      // The SDK generates the agent-access PSK, seals it under the user key, and stores the record
      // via `POST /connected-apps`; it returns the one-time plaintext PSK for the agent hand-off.
      // The plaintext stays client-side; a client fills the payload's `transport` field later.
      const { connectedApp, psk } = await this.connectedAppService.create(
        ConnectedAppType.AgentAccess,
        this.context.clientId,
        this.nameControl.value,
        userId,
      );
      createdConnectionId = connectedApp.id;

      // Hand the plaintext PSK (and the agent's loopback, when the server provides it) to the
      // completion connector; survives the navigation via sessionStorage.
      this.brokerStateService.set(this.state, psk, this.context.agentRedirectUri);

      // Identity grants consent and resumes the authorize request, issuing the code to the
      // registered redirect_uri (the completion page).
      window.location.href = await this.brokerApiService.buildConsentCallbackUrl(
        token,
        this.returnUrl,
      );
    } catch {
      // Roll back a connection persisted before we navigate away, so a failure up to this point
      // does not orphan a connection. This only covers pre-navigation failures: once the browser
      // leaves for the consent callback below, this component is gone, so a failure there (e.g. an
      // expired consent token) cannot be rolled back here — it leaves a user-revocable connection,
      // and the completion connector forwards the error to the agent.
      if (createdConnectionId != null) {
        try {
          await this.connectedAppService.revoke(createdConnectionId, userId);
        } catch {
          // Best-effort rollback; surface the original failure regardless.
        }
      }
      this.submitting = false;
      this.brokerStateService.clear(this.state);
      this.consentFailed = true;
      this.changeDetectorRef.detectChanges();
    }
  }

  async deny(): Promise<void> {
    this.brokerStateService.clear(this.state);
    const agentRedirect = this.context?.agentRedirectUri;
    if (agentRedirect != null && agentRedirect.length > 0 && this.state.length > 0) {
      // Send the denial back to the app through the completion connector, which only forwards to
      // loopback addresses and tells the agent to stop waiting.
      this.brokerStateService.setRedirect(this.state, agentRedirect);
      const query = new URLSearchParams({ error: "access_denied", state: this.state });
      window.location.href = `${new URL("oauth-complete-connector.html", window.location.href).href}?${query}`;
      return;
    }
    await this.router.navigate(["/"]);
  }
}
