import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { switchMap } from "rxjs";

import { AvailableRegionsService } from "@bitwarden/common/platform/abstractions/available-regions.service";
import {
  EnvironmentService,
  Region,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  DialogService,
  IconModule,
  LinkModule,
  MenuModule,
  ToastService,
  TooltipDirective,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SelfHostedEnvConfigDialogComponent } from "../self-hosted-env-config-dialog";

import { EnvironmentSelectorComponentService } from "./environment-selector-component.service";

/** The i18n key for the text shown before the environment name. */
export type EnvironmentSelectorLabel = "accessing" | "loggingInOn" | "creatingAccountOn";

/**
 * Which environment to source from:
 * - `global`: the pre-auth environment that the user selects and `setEnvironment` changes.
 * - `activeAccount`: the active account's post-auth environment (to display read-only on
 *    the lock screen, for example).
 */
export type EnvironmentSelectorSource = "global" | "activeAccount";

/** Shows the environment the user is on, and lets them change it. */
@Component({
  selector: "environment-selector",
  templateUrl: "environment-selector.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, IconModule, LinkModule, MenuModule, TooltipDirective],
  host: {
    class: "tw-block tw-mt-2 tw-text-xs",
    "[class.tw-text-fg-body]": "!isReadOnly()",
    "[class.tw-text-fg-inactive]": "isReadOnly()",
  },
})
export class EnvironmentSelectorComponent {
  private readonly environmentService = inject(EnvironmentService);
  private readonly availableRegionsService = inject(AvailableRegionsService);
  private readonly environmentSelectorComponentService = inject(
    EnvironmentSelectorComponentService,
  );
  private readonly dialogService = inject(DialogService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);

  /** The Region type, for referencing in the HTML template. */
  protected readonly Region = Region;

  /** The text to show before the environment name. */
  readonly label = input<EnvironmentSelectorLabel>("accessing");

  /** Shows the environment as plain text, without letting the user change it. */
  readonly isReadOnly = input(false, { transform: booleanAttribute });

  /** An optional tooltip shown over a read-only selector on hover or keyboard focus. */
  readonly readOnlyTooltip = input<string>();

  /** The `id` for the environment button, for QA automation. */
  readonly triggerId = input<string>();

  /** Whether to show self-hosted as an option in the menu. Depends on the client. */
  protected readonly showSelfHostedOption =
    this.environmentSelectorComponentService.showSelfHostedOption;

  /** A read-only selector always shows; an editable one only when the environment can be changed. */
  protected readonly visible = computed(
    () => this.isReadOnly() || this.environmentSelectorComponentService.canChangeEnvironment,
  );

  /** The environment observable to source from. */
  readonly environmentSource = input<EnvironmentSelectorSource>("global");

  private readonly environment = toSignal(
    toObservable(this.environmentSource).pipe(
      switchMap((source) =>
        source === "activeAccount"
          ? this.environmentService.environment$
          : this.environmentService.globalEnvironment$,
      ),
    ),
  );

  protected readonly availableRegions = toSignal(this.availableRegionsService.availableRegions$, {
    initialValue: [],
  });

  /** The selected cloud region, or `undefined` when the environment is self-hosted. */
  protected readonly selectedRegion = computed(() => {
    const region = this.environment()?.getRegion();
    return this.environmentService.availableRegions().find((r) => r.key === region);
  });

  /** The environment name to show: the region's domain, or for self-hosted a label or the hostname. */
  protected readonly environmentName = computed(() => {
    const region = this.selectedRegion();
    if (region) {
      return region.domain;
    }

    return this.isReadOnly()
      ? this.environment()?.getHostname()
      : this.i18nService.t("selfHostedServer");
  });

  protected async select(option: Region) {
    if (option === Region.SelfHosted) {
      const dialogResult = await SelfHostedEnvConfigDialogComponent.open(this.dialogService);

      if (dialogResult) {
        this.toastService.showToast({
          variant: "success",
          message: this.i18nService.t("environmentSaved"),
        });
      }

      // Don't proceed to setEnvironment when the self-hosted dialog is cancelled
      return;
    }

    await this.environmentService.setEnvironment(option);
  }
}
