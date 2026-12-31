import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormControl, ReactiveFormsModule } from "@angular/forms";
import { ActivatedRoute } from "@angular/router";
import { distinctUntilChanged, map, of, switchMap } from "rxjs";

import { SecretListView } from "@bitwarden/bit-sm";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import {
  DialogService,
  SearchModule,
  SpinnerComponent,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SecretDetailService } from "./secret-detail.service";
import { SecretListService, SecretListState } from "./secret-list.service";
import { SecretViewDialogComponent } from "./secret-view-dialog.component";
import { SecretsListComponent } from "./secrets-list.component";

/** Read-only secrets of the organization in the route, like the web vault's Secrets page. */
@Component({
  selector: "app-secrets",
  templateUrl: "./secrets.component.html",
  imports: [
    I18nPipe,
    ReactiveFormsModule,
    SearchModule,
    SecretsListComponent,
    SpinnerComponent,
    TypographyModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecretsComponent {
  private readonly secretList = inject(SecretListService);
  private readonly secretDetail = inject(SecretDetailService);
  private readonly dialogService = inject(DialogService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);

  protected readonly searchControl = new FormControl("", { nonNullable: true });
  protected readonly search = toSignal(this.searchControl.valueChanges, { initialValue: "" });

  // `:organizationId` belongs to the parent layout route.
  private readonly organizationId$ = inject(ActivatedRoute).parent!.paramMap.pipe(
    map((params) => params.get("organizationId") as OrganizationId | null),
    distinctUntilChanged(),
  );

  protected readonly state = toSignal(
    this.organizationId$.pipe(
      switchMap((id) =>
        id ? this.secretList.list$(id) : of<SecretListState>({ status: "loading" }),
      ),
    ),
    { initialValue: { status: "loading" } },
  );

  protected viewSecret(secret: SecretListView) {
    SecretViewDialogComponent.open(this.dialogService, {
      secret$: this.secretDetail.secret$(secret.id),
    });
  }

  protected copySecretName(secret: SecretListView) {
    this.copy(secret.name, "name");
  }

  protected copySecretUuid(secret: SecretListView) {
    this.copy(secret.id, "uuid");
  }

  protected async copySecretValue(secret: SecretListView) {
    const value = await this.secretDetail.value(secret.id);
    if (value === undefined) {
      this.toastService.showToast({
        variant: "error",
        message: this.i18nService.t("errorOccurred"),
      });
      return;
    }
    this.copy(value, "value");
  }

  /** Desktop's clipboard clears the copied text after the user's clipboard timeout. */
  private copy(text: string, labelKey: string) {
    this.platformUtilsService.copyToClipboard(text);
    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("valueCopied", this.i18nService.t(labelKey)),
    });
  }
}
