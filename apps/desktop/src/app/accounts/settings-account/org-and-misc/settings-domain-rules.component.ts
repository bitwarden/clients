import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from "@angular/core";
import { FormArray, FormControl, ReactiveFormsModule } from "@angular/forms";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { UpdateDomainsRequest } from "@bitwarden/common/models/request/update-domains.request";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import {
  AsyncActionsModule,
  ButtonModule,
  CalloutModule,
  FormFieldModule,
  IconButtonModule,
  IconModule,
  SegmentedCardComponent,
  SwitchComponent,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

export type GlobalDomainRow = Readonly<{
  type: number;
  domains: string;
}>;

/**
 * Equivalent domain rules (custom and global) for the active account. Reads and writes the
 * same `/settings/domains` endpoint as the web vault, then runs a full sync so the locally
 * cached equivalent domains used for autofill matching pick up the change.
 */
@Component({
  selector: "app-settings-org-and-misc-domain-rules",
  templateUrl: "settings-domain-rules.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncActionsModule,
    ButtonModule,
    CalloutModule,
    FormFieldModule,
    I18nPipe,
    IconButtonModule,
    IconModule,
    ReactiveFormsModule,
    SegmentedCardComponent,
    SwitchComponent,
    TypographyModule,
  ],
})
export class SettingsDomainRulesComponent implements OnInit {
  private readonly apiService = inject(ApiService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly validationService = inject(ValidationService);
  private readonly syncService = inject(SyncService);
  private readonly toastService = inject(ToastService);

  /** Domain rules are an account setting supported on cloud and self-hosted servers alike. */
  readonly available = signal(true).asReadonly();

  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly showGlobal = signal(false);
  protected readonly globalDomains = signal<GlobalDomainRow[]>([]);

  protected readonly customDomains = new FormArray<FormControl<string>>([]);
  /** One control per entry in `globalDomains`; `true` means the global rule is included. */
  protected readonly globalIncluded = new FormArray<FormControl<boolean>>([]);

  async ngOnInit() {
    await this.load();
  }

  protected readonly reload = async () => {
    await this.load();
  };

  protected addCustomDomain(value = "") {
    this.customDomains.push(new FormControl(value, { nonNullable: true }));
    this.customDomains.markAsDirty();
  }

  protected removeCustomDomain(index: number) {
    this.customDomains.removeAt(index);
    this.customDomains.markAsDirty();
  }

  /** Copies a global rule into the custom list and excludes the global one, like the web vault. */
  protected customizeGlobalDomain(index: number) {
    const row = this.globalDomains()[index];
    if (row == null) {
      return;
    }
    this.globalIncluded.at(index).setValue(false);
    this.globalIncluded.markAsDirty();
    this.addCustomDomain(row.domains);
  }

  protected toggleGlobal() {
    this.showGlobal.update((shown) => !shown);
  }

  protected readonly save = async () => {
    const request = new UpdateDomainsRequest();

    const excluded = this.globalDomains()
      .filter((_, index) => this.globalIncluded.at(index)?.value === false)
      .map((row) => row.type);
    request.excludedGlobalEquivalentDomains = excluded.length > 0 ? excluded : null;

    const custom = this.customDomains.value
      .filter((value) => value != null && value.trim() !== "")
      .map((value) =>
        value
          .split(",")
          .map((domain) => domain.trim())
          .filter((domain) => domain !== ""),
      )
      .filter((group) => group.length > 0);
    request.equivalentDomains = custom.length > 0 ? custom : null;

    try {
      await this.apiService.putSettingsDomains(request);
    } catch (e) {
      this.validationService.showError(e);
      return;
    }

    this.customDomains.markAsPristine();
    this.globalIncluded.markAsPristine();
    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("domainsUpdated"),
    });

    try {
      await this.syncService.fullSync(true);
    } catch (e) {
      this.logService.error(e);
    }
  };

  private async load() {
    this.loading.set(true);
    this.loadFailed.set(false);
    try {
      const response = await this.apiService.getSettingsDomains();

      this.customDomains.clear();
      for (const group of response.equivalentDomains ?? []) {
        this.customDomains.push(new FormControl(group.join(", "), { nonNullable: true }));
      }

      const rows: GlobalDomainRow[] = [];
      this.globalIncluded.clear();
      for (const global of response.globalEquivalentDomains ?? []) {
        rows.push({ type: global.type, domains: (global.domains ?? []).join(", ") });
        this.globalIncluded.push(new FormControl(!global.excluded, { nonNullable: true }));
      }
      this.globalDomains.set(rows);

      this.customDomains.markAsPristine();
      this.globalIncluded.markAsPristine();
    } catch (e) {
      this.logService.error(e);
      this.loadFailed.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
