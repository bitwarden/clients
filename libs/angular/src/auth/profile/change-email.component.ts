import {
  ChangeDetectionStrategy,
  Component,
  input,
  OnInit,
  output,
  Signal,
  signal,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";
import { firstValueFrom, from, map } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { TwoFactorProviderType } from "@bitwarden/common/auth/enums/two-factor-provider-type";
import { LogoutService } from "@bitwarden/common/auth/logout";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { ChangeEmailService } from "@bitwarden/common/auth/services/change-email/change-email.service";
import { TwoFactorService } from "@bitwarden/common/auth/two-factor";
import { assertNonNullish } from "@bitwarden/common/auth/utils";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import {
  AsyncActionsModule,
  ButtonModule,
  CalloutModule,
  FormFieldModule,
  IconButtonModule,
  ToastService,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

@Component({
  selector: "app-change-email",
  templateUrl: "change-email.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    AsyncActionsModule,
    ButtonModule,
    CalloutModule,
    FormFieldModule,
    IconButtonModule,
    I18nPipe,
  ],
})
export class ChangeEmailComponent implements OnInit {
  protected readonly userVerificationSuccessful = signal(false);
  protected readonly showTwoFactorEmailWarning = signal(false);
  protected readonly userId = signal<UserId | undefined>(undefined);

  protected readonly selfServiceChangeEmailEnabled: Signal<boolean>;

  /** Emits after the email change is confirmed, so a hosting dialog can close itself. */
  readonly emailChanged = output<void>();

  /**
   * Whether to look up the enabled two-step login providers to show the email warning. Clients that
   * the server does not allow to call `GET /two-factor` (it is web-only, and the shared ApiService
   * signs the user out on any authenticated 403) must set this to false.
   */
  readonly checkTwoFactorEmailWarning = input(true);

  /**
   * Lays the first step out as confirm master password, current email (read-only), then new email.
   * Off keeps the original master password, new email order.
   */
  readonly showCurrentEmail = input(false);

  protected readonly currentEmail = toSignal(
    this.accountService.activeAccount$.pipe(map((account) => account?.email ?? "")),
    { initialValue: "" },
  );

  readonly formGroup = this.formBuilder.group({
    userVerificationAndNewEmail: this.formBuilder.group({
      masterPassword: ["", [Validators.required]],
      newEmail: ["", [Validators.required, Validators.email]],
    }),
    emailOwnershipVerification: [{ value: "", disabled: true }, [Validators.required]],
  });

  constructor(
    private readonly accountService: AccountService,
    private readonly twoFactorService: TwoFactorService,
    private readonly i18nService: I18nService,
    private readonly logoutService: LogoutService,
    private readonly formBuilder: FormBuilder,
    private readonly toastService: ToastService,
    private readonly changeEmailService: ChangeEmailService,
    private readonly configService: ConfigService,
  ) {
    this.selfServiceChangeEmailEnabled = toSignal(
      from(this.configService.getFeatureFlag(FeatureFlag.PM30806_SelfServiceChangeEmailCommand)),
      { initialValue: false },
    );
  }

  async ngOnInit() {
    this.userId.set(await firstValueFrom(getUserId(this.accountService.activeAccount$)));

    if (!this.checkTwoFactorEmailWarning()) {
      return;
    }

    const twoFactorProviders = await this.twoFactorService.getEnabledTwoFactorProviders();
    this.showTwoFactorEmailWarning.set(
      twoFactorProviders.data.some((p) => p.type === TwoFactorProviderType.Email && p.enabled),
    );
  }

  readonly submit = async () => {
    const userId = this.userId();
    if (userId == null) {
      throw new Error("Can't find user");
    }

    // This form has multiple steps, so we need to mark all the groups as touched.
    this.formGroup.controls.userVerificationAndNewEmail.markAllAsTouched();

    if (this.userVerificationSuccessful()) {
      this.formGroup.controls.emailOwnershipVerification.markAllAsTouched();
    }

    if (this.formGroup.invalid) {
      return;
    }

    const userVerificationForm = this.formGroup.controls.userVerificationAndNewEmail.value;
    const newEmail = userVerificationForm.newEmail?.trim().toLowerCase();
    const masterPassword = userVerificationForm.masterPassword;

    const ctx = "Could not update email.";
    assertNonNullish(newEmail, "email", ctx);
    assertNonNullish(masterPassword, "password", ctx);

    if (!this.userVerificationSuccessful()) {
      await this.changeEmailService.requestEmailToken(masterPassword, newEmail, userId);
      this.advanceToEmailOwnershipVerification();
    } else {
      const emailOtp = this.formGroup.value.emailOwnershipVerification;
      if (emailOtp == null) {
        throw new Error("Missing token");
      }

      await this.changeEmailService.confirmEmailChange(masterPassword, newEmail, emailOtp, userId);
      this.resetFormsToInitialState();
      this.emailChanged.emit();
      if (this.selfServiceChangeEmailEnabled()) {
        await this.accountService.setAccountEmail(userId, newEmail);
        this.toastService.showToast({
          variant: "success",
          title: this.i18nService.t("emailChanged"),
          message: "",
        });
      } else {
        this.toastService.showToast({
          variant: "success",
          title: this.i18nService.t("emailChanged"),
          message: this.i18nService.t("logBackIn"),
        });
        await this.logoutService.logout(userId, "emailChanged");
      }
    }
  };

  advanceToEmailOwnershipVerification() {
    this.formGroup.controls.userVerificationAndNewEmail.disable();
    this.formGroup.controls.emailOwnershipVerification.enable();

    this.userVerificationSuccessful.set(true);
  }

  resetFormsToInitialState() {
    this.formGroup.reset();
    this.formGroup.controls.userVerificationAndNewEmail.enable();
    this.formGroup.controls.emailOwnershipVerification.disable();

    this.userVerificationSuccessful.set(false);
  }
}
