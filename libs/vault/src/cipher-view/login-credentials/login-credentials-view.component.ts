// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule, DatePipe } from "@angular/common";
import {
  Component,
  ElementRef,
  EventEmitter,
  inject,
  input,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewChild,
  computed,
} from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { Observable, switchMap } from "rxjs";

import { PremiumBadgeComponent } from "@bitwarden/angular/billing/components/premium-badge";
import { JslibModule } from "@bitwarden/angular/jslib.module";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { EventCollectionService, EventType } from "@bitwarden/common/dirt/event-logs";
import { RiskCategory } from "@bitwarden/common/dirt/vault-health/models";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  BadgeComponent,
  BadgeVariant,
  BitwardenIcon,
  FormFieldModule,
  SectionHeaderComponent,
  TypographyModule,
  LinkModule,
  IconButtonModule,
  ColorPasswordModule,
} from "@bitwarden/components";

import { BitTotpCountdownComponent } from "../../components/totp-countdown/totp-countdown.component";
import { TotpUpgradeCalloutComponent } from "../../components/totp-upgrade-callout/totp-upgrade-callout.component";
import { ReadOnlyCipherCardComponent } from "../read-only-cipher-card/read-only-cipher-card.component";

type RiskBadge = {
  labelKey: string;
  tooltipKey: string;
  icon: BitwardenIcon;
  variant: BadgeVariant;
};

/** Badge styling per risk category; icons and colors match the Health tab. */
const RISK_BADGES: Record<RiskCategory, RiskBadge> = {
  [RiskCategory.Exposed]: {
    labelKey: "exposed",
    tooltipKey: "passwordExposedInDataBreach",
    icon: "bwi-error",
    variant: "danger",
  },
  [RiskCategory.Weak]: {
    labelKey: "weak",
    tooltipKey: "passwordTooShortOrSimple",
    icon: "bwi-warning",
    variant: "warning",
  },
  [RiskCategory.Reused]: {
    labelKey: "reused",
    tooltipKey: "passwordReusedForSeveralLogins",
    icon: "bwi-refresh",
    variant: "primary",
  },
};

/** Shown when an org flagged the password but this member's view can't determine why. */
const FLAGGED_RISK_BADGE: RiskBadge = {
  labelKey: "passwordAtRisk",
  tooltipKey: "passwordFlaggedByOrganization",
  icon: "bwi-warning",
  variant: "warning",
};

type TotpCodeValues = {
  totpCode: string;
  totpCodeFormatted?: string;
};

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-login-credentials-view",
  templateUrl: "login-credentials-view.component.html",
  imports: [
    CommonModule,
    JslibModule,
    SectionHeaderComponent,
    TypographyModule,
    FormFieldModule,
    IconButtonModule,
    ColorPasswordModule,
    BitTotpCountdownComponent,
    ReadOnlyCipherCardComponent,
    LinkModule,
    PremiumBadgeComponent,
    BadgeComponent,
    TotpUpgradeCalloutComponent,
  ],
})
export class LoginCredentialsViewComponent implements OnChanges {
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input() cipher: CipherView;
  protected readonly activeUserId = input<UserId | null>(null);
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input() showChangePasswordLink: boolean;
  readonly changePasswordLink = input<string | undefined>();
  readonly passwordRiskCategory = input<RiskCategory | null>(null);
  protected readonly riskBadge = computed(() => {
    const category = this.passwordRiskCategory();
    return category ? RISK_BADGES[category] : FLAGGED_RISK_BADGE;
  });
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-output-emitter-ref
  @Output() handleChangePassword = new EventEmitter<void>();
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @ViewChild("passwordInput")
  private passwordInput!: ElementRef<HTMLInputElement>;
  /**
   * Optional input for manually specifying whether the user can be considered
   * premium in anonymous environments where the userId is not available
   */
  readonly hasAnonymousPremium = input<boolean>(false);
  readonly hasAnonymousPremium$ = toObservable(this.hasAnonymousPremium);
  readonly allowPremiumUpgradeCallout = input<boolean>(false);

  readonly activeUserId$ = toObservable(this.activeUserId);

  isPremium$: Observable<boolean> = this.activeUserId$.pipe(
    switchMap((userId) => {
      if (userId) {
        return this.billingAccountProfileStateService.hasPremiumFromAnySource$(userId);
      } else {
        return this.hasAnonymousPremium$;
      }
    }),
  );
  protected readonly isPremium = toSignal(this.isPremium$, { initialValue: false });
  showPasswordCount: boolean = false;
  passwordRevealed: boolean = false;
  totpCodeCopyObj: TotpCodeValues;

  private datePipe = inject(DatePipe);
  private readonly configService = inject(ConfigService);
  private readonly premiumUpgradePromptService = inject(PremiumUpgradePromptService);

  protected readonly upgradePathsFlagOn = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.PM42214_FeatureBasedUpgradePaths),
    { initialValue: false },
  );

  constructor(
    private billingAccountProfileStateService: BillingAccountProfileStateService,
    private i18nService: I18nService,
    private eventCollectionService: EventCollectionService,
  ) {}

  protected get isOrgOwned(): boolean {
    return this.cipher.organizationId != null;
  }

  protected get calloutReplacesTotpField(): boolean {
    return this.allowPremiumUpgradeCallout() && !this.isPremium() && !this.isOrgOwned;
  }

  protected get showPremiumBadge(): boolean {
    const shouldShowCallout = this.upgradePathsFlagOn() && this.calloutReplacesTotpField;
    return !this.isPremium() && !shouldShowCallout;
  }

  protected get showLoginCredentialsSection(): boolean {
    if (!this.upgradePathsFlagOn()) {
      return true;
    }
    const { username, password, fido2Credentials } = this.cipher.login;
    return !!username || !!password || fido2Credentials?.length > 0;
  }

  protected get totpLabelKey(): string {
    return this.upgradePathsFlagOn() ? "totpCode" : "verificationCodeTotp";
  }

  get fido2CredentialCreationDateValue(): string {
    const dateCreated = this.i18nService.t("dateCreated");
    const creationDate = this.datePipe.transform(
      this.cipher.login.fido2Credentials[0]?.creationDate,
      "medium",
    );
    return `${dateCreated} ${creationDate}`;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes["cipher"]) {
      if (this.passwordInput?.nativeElement) {
        // Reset password input type in case it's been toggled
        this.passwordInput.nativeElement.type = "password";
      }
      this.passwordRevealed = false;
      this.showPasswordCount = false;
    }
  }

  async pwToggleValue(passwordVisible: boolean) {
    this.passwordRevealed = passwordVisible;

    if (passwordVisible) {
      await this.eventCollectionService.collect(
        EventType.Cipher_ClientToggledPasswordVisible,
        this.cipher.id,
        false,
        this.cipher.organizationId,
      );
    }
  }

  togglePasswordCount() {
    this.showPasswordCount = !this.showPasswordCount;
  }

  setTotpCopyCode(e: TotpCodeValues) {
    this.totpCodeCopyObj = e;
  }

  async logCopyEvent() {
    await this.eventCollectionService.collect(
      EventType.Cipher_ClientCopiedPassword,
      this.cipher.id,
      false,
      this.cipher.organizationId,
    );
  }

  protected async promptForPremium() {
    await this.premiumUpgradePromptService.promptForPremium(this.cipher.organizationId);
  }

  launchChangePasswordEvent(): void {
    this.handleChangePassword.emit();
  }
}
