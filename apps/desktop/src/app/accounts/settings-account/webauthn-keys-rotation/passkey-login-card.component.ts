import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { of, switchMap } from "rxjs";

import {
  WebauthnLoginAdminService,
  WebauthnLoginCredentialPrfStatus,
  WebauthnLoginCredentialView,
} from "@bitwarden/angular/auth/webauthn-keys-rotation";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import {
  ButtonModule,
  DialogService,
  IconModule,
  SegmentedCardComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { launchWebVaultPath, SETTINGS_WEB_CLIENT_ONLY_API } from "../web-client-only-api";

import { DesktopWebAuthnCapabilityService } from "./desktop-webauthn-capability.service";
import { RemovePasskeyDialogComponent } from "./remove-passkey-dialog.component";

/**
 * Log in with passkey: lists the account's passkeys and removes them. Adding a passkey and turning on
 * encryption need a WebAuthn ceremony the desktop renderer cannot run yet, so those actions stay
 * disabled with an explanation until {@link DesktopWebAuthnCapabilityService} allows them.
 */
@Component({
  selector: "app-settings-webauthn-keys-rotation-passkey-login",
  templateUrl: "passkey-login-card.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, IconModule, SegmentedCardComponent, TypographyModule, I18nPipe],
  host: { "aria-live": "polite", "[attr.aria-busy]": "loading()" },
})
export class PasskeyLoginCardComponent {
  private readonly webauthnService = inject(WebauthnLoginAdminService);
  private readonly policyService = inject(PolicyService);
  private readonly accountService = inject(AccountService);
  private readonly dialogService = inject(DialogService);
  private readonly capability = inject(DesktopWebAuthnCapabilityService);
  private readonly environmentService = inject(EnvironmentService);
  private readonly platformUtilsService = inject(PlatformUtilsService);

  /**
   * Removing a passkey is a web-client-only endpoint on the server; a 403 would sign the user out.
   * While that holds, the Remove button is replaced by a link to the web vault.
   */
  protected readonly removeInWebVaultOnly = inject(SETTINGS_WEB_CLIENT_ONLY_API);

  protected readonly PrfStatus = WebauthnLoginCredentialPrfStatus;
  protected readonly maxCredentialCount = WebauthnLoginAdminService.MaxCredentialCount;
  protected readonly creationSupported = this.capability.credentialCreation;
  protected readonly prfAssertionSupported = this.capability.prfAssertion;

  protected readonly credentials = toSignal<WebauthnLoginCredentialView[] | undefined>(
    this.webauthnService.getCredentials$(),
    { initialValue: undefined },
  );
  protected readonly loading = toSignal(this.webauthnService.loading$, { initialValue: true });
  protected readonly requireSso = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account == null
          ? of(false)
          : this.policyService.policyAppliesToUser$(PolicyType.RequireSso, account.id),
      ),
    ),
    { initialValue: false },
  );

  protected readonly hasCredentials = computed(() => (this.credentials()?.length ?? 0) > 0);
  protected readonly limitReached = computed(
    () => (this.credentials()?.length ?? 0) >= this.maxCredentialCount,
  );
  protected readonly canAdd = computed(
    () =>
      this.credentials() !== undefined &&
      !this.limitReached() &&
      !this.requireSso() &&
      this.creationSupported,
  );

  /**
   * Shown when there is something to manage here: existing passkeys to review or remove, or (once
   * desktop can register credentials) room to add one.
   */
  readonly available = computed(
    () => this.hasCredentials() || (this.creationSupported && !this.requireSso()),
  );

  protected async openWebVault(): Promise<void> {
    await launchWebVaultPath(
      this.environmentService,
      this.platformUtilsService,
      "settings/security/password",
    );
  }

  protected removePasskey(credential: WebauthnLoginCredentialView): void {
    if (this.removeInWebVaultOnly) {
      return;
    }
    RemovePasskeyDialogComponent.open(this.dialogService, { credential });
  }
}
