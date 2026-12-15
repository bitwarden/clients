import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormControl, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom, map, shareReplay } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { SUPPORTED_FORMS_MAP_VERSION } from "@bitwarden/common/autofill/constants";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { TargetingRulesByDomain, UserTargetingRules } from "@bitwarden/common/autofill/types";
import { parseFormsMapResource } from "@bitwarden/common/autofill/utils/forms-map-validation";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  ButtonModule,
  CardComponent,
  FormFieldModule,
  LinkModule,
  SectionComponent,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";

import { PopOutComponent } from "../../../platform/popup/components/pop-out.component";
import { PopupFooterComponent } from "../../../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../platform/popup/layout/popup-page.component";
import { PopupRouterCacheService } from "../../../platform/popup/view-cache/popup-router-cache.service";

/** Formats host rules as the Forms Map document shown to the user for editing. */
function formatTargetingRules(hosts: TargetingRulesByDomain): string {
  return JSON.stringify({ hosts }, null, 2);
}

function formatUserTargetingRules(userTargetingRules: UserTargetingRules | null): string {
  if (!userTargetingRules) {
    return "";
  }

  return formatTargetingRules(userTargetingRules.hosts);
}

/** Checks CSS selector syntax by letting the browser's selector parser evaluate it. */
function isValidSelector(selector: string): boolean {
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch {
    return false;
  }
}

@Component({
  selector: "app-custom-fill-assist",
  templateUrl: "custom-fill-assist.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    CardComponent,
    CommonModule,
    FormFieldModule,
    JslibModule,
    LinkModule,
    PopOutComponent,
    PopupFooterComponent,
    PopupHeaderComponent,
    PopupPageComponent,
    ReactiveFormsModule,
    SectionComponent,
    TypographyModule,
  ],
})
export class CustomFillAssistComponent {
  private readonly domainSettingsService = inject(DomainSettingsService);
  private readonly accountService = inject(AccountService);
  private readonly i18nService = inject(I18nService);
  private readonly toastService = inject(ToastService);
  private readonly popupRouterCacheService = inject(PopupRouterCacheService);

  protected readonly rulesControl = new FormControl<string>("", { nonNullable: true });

  private readonly storedRulesText$ = this.domainSettingsService.userTargetingRules$.pipe(
    map(formatUserTargetingRules),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** `undefined` until the stored rules have loaded */
  private readonly storedRulesText = toSignal(this.storedRulesText$);

  private readonly rulesValue = toSignal(this.rulesControl.valueChanges, {
    initialValue: this.rulesControl.value,
  });

  protected readonly loading = computed(() => this.storedRulesText() === undefined);
  protected readonly saving = signal(false);
  protected readonly empty = computed(() => this.rulesValue() === "");
  protected readonly pristine = computed(
    () => this.loading() || this.rulesValue() === this.storedRulesText(),
  );

  constructor() {
    // Reflect stored rules (including account switches and writes from other
    // contexts) in the editor.
    this.storedRulesText$
      .pipe(takeUntilDestroyed())
      .subscribe((storedRulesText) => this.rulesControl.setValue(storedRulesText));
  }

  protected clear(): void {
    this.rulesControl.setValue("");
  }

  protected async save(): Promise<void> {
    if (this.pristine() || this.saving()) {
      return;
    }

    this.saving.set(true);

    try {
      const rulesText = this.rulesControl.value;
      const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));

      if (!rulesText.trim()) {
        await this.domainSettingsService.setUserTargetingRules(null, userId);
        this.rulesControl.setValue("");
        this.toastService.showToast({
          message: this.i18nService.t("customFillAssistRulesCleared"),
          title: "",
          variant: "success",
        });
        return;
      }

      const validationResult = parseFormsMapResource(rulesText, { isValidSelector });

      if (!validationResult.valid) {
        // Leave the input as-is so the user can correct it
        this.toastService.showToast({
          message: this.i18nService.t("customFillAssistRulesInvalid"),
          title: "",
          variant: "error",
        });
        return;
      }

      await this.domainSettingsService.setUserTargetingRules(
        {
          validatedSchemaVersion: SUPPORTED_FORMS_MAP_VERSION,
          hosts: validationResult.rules,
        },
        userId,
      );
      this.rulesControl.setValue(formatTargetingRules(validationResult.rules));
      this.toastService.showToast({
        message: this.i18nService.t("customFillAssistRulesSaved"),
        title: "",
        variant: "success",
      });
    } catch {
      this.toastService.showToast({
        message: this.i18nService.t("unexpectedError"),
        title: "",
        variant: "error",
      });
    } finally {
      this.saving.set(false);
    }
  }

  protected async cancel(): Promise<void> {
    await this.popupRouterCacheService.back();
  }
}
