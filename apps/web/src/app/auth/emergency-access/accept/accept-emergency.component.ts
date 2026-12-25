import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from "@angular/core";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { firstValueFrom } from "rxjs";

import { AcceptFlowService } from "@bitwarden/angular/auth/accept-flow";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ButtonModule, IconModule, ToastService, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { EmergencyAccessModule } from "../emergency-access.module";
import { EmergencyAccessInvite } from "../models/emergency-access-invite";
import { EmergencyAccessService } from "../services/emergency-access.service";

@Component({
  templateUrl: "accept-emergency.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    EmergencyAccessModule,
    I18nPipe,
    IconModule,
    RouterLink,
    TypographyModule,
  ],
})
export class AcceptEmergencyComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly i18nService = inject(I18nService);
  private readonly acceptFlowService = inject(AcceptFlowService);
  private readonly emergencyAccessService = inject(EmergencyAccessService);
  private readonly toastService = inject(ToastService);

  /**
   * Set only when a logged-out user opens a valid invite link. While null, the template shows
   * a spinner, so the log-in options never show on the authed or error paths.
   */
  protected readonly invite = signal<EmergencyAccessInvite | null>(null);

  async ngOnInit() {
    const qParams = await firstValueFrom(this.route.queryParams);
    await this.acceptFlowService.run<EmergencyAccessInvite>(qParams, {
      failedMessage: "emergencyInviteAcceptFailed",
      failedShortMessage: "emergencyInviteAcceptFailedShort",
      parse: (params) => EmergencyAccessInvite.fromUrlParams(params),
      authedHandler: (invite) => this.authedHandler(invite),
      unauthedHandler: async (invite) => this.invite.set(invite),
    });
  }

  protected async register(invite: EmergencyAccessInvite): Promise<void> {
    // We don't need users to complete email verification if they are coming directly from an emailed invite.
    // Therefore, we skip /signup and navigate directly to /finish-signup.
    await this.router.navigate(["/finish-signup"], {
      queryParams: {
        email: invite.email,
        acceptEmergencyAccessInviteToken: invite.token,
        emergencyAccessId: invite.id,
      },
    });
  }

  private async authedHandler(invite: EmergencyAccessInvite): Promise<void> {
    await this.emergencyAccessService.accept(invite.id, invite.token);
    this.toastService.showToast({
      variant: "success",
      title: this.i18nService.t("inviteAccepted"),
      message: this.i18nService.t("emergencyInviteAcceptedDesc"),
      timeout: 10000,
    });
    await this.router.navigate(["/vault"]);
  }
}
