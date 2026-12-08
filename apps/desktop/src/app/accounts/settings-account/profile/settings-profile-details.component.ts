import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormControl, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom, map, of, switchMap } from "rxjs";

import { ChangeAvatarDialogComponent } from "@bitwarden/angular/auth/profile";
import { UserDecryptionOptionsServiceAbstraction } from "@bitwarden/auth/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { TokenService } from "@bitwarden/common/auth/abstractions/token.service";
import { UpdateProfileRequest } from "@bitwarden/common/auth/models/request/update-profile.request";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { ProfileResponse } from "@bitwarden/common/models/response/profile.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import {
  AsyncActionsModule,
  AvatarModule,
  ButtonModule,
  CalloutModule,
  DialogService,
  FormFieldModule,
  IconModule,
  LinkModule,
  SegmentedCardComponent,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SettingsProfileChangeEmailDialogComponent } from "./settings-profile-change-email-dialog.component";

/**
 * "Profile" card on the account settings page: email verification prompt, display name,
 * email (with the change-email flow) and avatar color. The account fingerprint row lives in
 * the sign-in and security card, so it is intentionally not rendered here.
 */
@Component({
  selector: "app-settings-profile-details",
  templateUrl: "settings-profile-details.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    AsyncActionsModule,
    AvatarModule,
    ButtonModule,
    CalloutModule,
    FormFieldModule,
    IconModule,
    LinkModule,
    SegmentedCardComponent,
    TypographyModule,
    I18nPipe,
  ],
})
export class SettingsProfileDetailsComponent implements OnInit {
  private readonly accountService = inject(AccountService);
  private readonly apiService = inject(ApiService);
  private readonly avatarService = inject(AvatarService);
  private readonly dialogService = inject(DialogService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly organizationService = inject(OrganizationService);
  private readonly toastService = inject(ToastService);
  private readonly tokenService = inject(TokenService);
  private readonly validationService = inject(ValidationService);
  private readonly userDecryptionOptionsService = inject(UserDecryptionOptionsServiceAbstraction);

  protected readonly claimedAccountsHelpUrl = "https://bitwarden.com/help/claimed-accounts";

  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly profile = signal<ProfileResponse | undefined>(undefined);

  /** Matches the server-side limit on the account name. */
  protected readonly maxNameLength = 50;

  protected readonly nameControl = new FormControl("", { nonNullable: true });

  /** The trimmed name as last loaded from or saved to the server. */
  private readonly savedName = signal("");
  private readonly saving = signal(false);

  private readonly account = toSignal(this.accountService.activeAccount$, { initialValue: null });

  /** The card is shown whenever an account is active. */
  readonly available = computed(() => this.account() != null);

  protected readonly email = computed(() => this.account()?.email ?? "");
  protected readonly emailVerified = computed(() => this.account()?.emailVerified ?? true);

  protected readonly avatarColor = toSignal(this.avatarService.avatarColor$, {
    initialValue: null,
  });

  private readonly enteredName = toSignal(this.nameControl.valueChanges, { initialValue: "" });

  /** Save is only offered when the trimmed name differs from the saved one. */
  protected readonly canSaveName = computed(
    () => this.enteredName().trim() !== this.savedName() && !this.saving(),
  );

  protected readonly avatarText = computed(() => {
    const name = this.enteredName().trim();
    return name.length > 0 ? name : this.email();
  });

  /** Changing email requires the master password, so users without one cannot change it here. */
  protected readonly hasMasterPassword = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account == null
          ? of(false)
          : this.userDecryptionOptionsService.hasMasterPasswordById$(account.id),
      ),
    ),
    { initialValue: false },
  );

  protected readonly managingOrganization = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account == null ? of([]) : this.organizationService.organizations$(account.id),
      ),
      map((organizations) => organizations.find((o) => o.userIsClaimedByOrganization === true)),
    ),
  );

  async ngOnInit(): Promise<void> {
    await this.loadProfile();
  }

  protected readonly loadProfile = async (): Promise<void> => {
    this.loading.set(true);
    this.loadFailed.set(false);
    try {
      const profile = await this.apiService.getProfile();
      this.profile.set(profile);
      this.savedName.set((profile.name ?? "").trim());
      this.nameControl.setValue(profile.name ?? "");
      this.nameControl.markAsPristine();
    } catch (e) {
      this.logService.error("[SettingsProfileDetailsComponent] Failed to load profile", e);
      this.loadFailed.set(true);
    } finally {
      this.loading.set(false);
    }
  };

  protected readonly saveName = async (): Promise<void> => {
    if (this.saving() || !this.canSaveName()) {
      return;
    }
    this.saving.set(true);
    try {
      const name = this.nameControl.value.trim();
      const userId = await firstValueFrom(getUserId(this.accountService.activeAccount$));

      const profile = await this.apiService.putProfile(new UpdateProfileRequest(name));
      const savedName = profile?.name ?? name;
      // Keep the account switcher and other local views in step without waiting for a sync.
      await this.accountService.setAccountName(userId, savedName);
      this.savedName.set(savedName.trim());
      this.nameControl.setValue(name);
      this.nameControl.markAsPristine();

      this.toastService.showToast({
        variant: "success",
        message: this.i18nService.t("accountUpdated"),
      });
    } finally {
      this.saving.set(false);
    }
  };

  /** Enter in the name field saves like the button; the field is not inside a submitting form. */
  protected async onNameEnter(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSaveName()) {
      return;
    }
    try {
      await this.saveName();
    } catch (e) {
      this.logService.error("[SettingsProfileDetailsComponent] Failed to save name", e);
      this.validationService.showError(e);
    }
  }

  protected openChangeEmail(): void {
    SettingsProfileChangeEmailDialogComponent.open(this.dialogService);
  }

  protected openChangeAvatar(): void {
    const profile = this.profile();
    if (profile == null) {
      return;
    }
    ChangeAvatarDialogComponent.open(this.dialogService, { data: { profile, simplified: true } });
  }

  /**
   * Mirrors the web vault verify-email banner: refresh the identity token first in case the
   * address was verified elsewhere, otherwise ask the server to send a new verification email.
   */
  protected readonly sendVerificationEmail = async (): Promise<void> => {
    const userId = await firstValueFrom(getUserId(this.accountService.activeAccount$));

    await this.apiService.refreshIdentityToken();
    if (await this.tokenService.getEmailVerified()) {
      await this.accountService.setAccountEmailVerified(userId, true);
      this.toastService.showToast({
        variant: "success",
        message: this.i18nService.t("emailVerified"),
      });
      return;
    }

    await this.apiService.postAccountVerifyEmail();
    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("checkInboxForVerification"),
    });
  };
}
