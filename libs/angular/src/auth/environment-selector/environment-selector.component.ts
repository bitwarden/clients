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
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SelfHostedEnvConfigDialogComponent } from "../self-hosted-env-config-dialog";

import { EnvironmentSelectorComponentService } from "./environment-selector-component.service";

/** The i18n key for the text shown before the server name. */
export type EnvironmentSelectorLabel = "accessing" | "loggingInOn" | "creatingAccountOn";

/**
 * Which environment to show:
 * - `global`: the pre-login environment, which is the one the user picks and `setEnvironment` changes.
 * - `activeAccount`: the active account's environment, e.g. for the lock screen.
 */
export type EnvironmentSelectorSource = "global" | "activeAccount";

/**
 * Shows the server (environment) the user is on, and lets them change it.
 *
 * By default it renders the footer style ("Accessing: bitwarden.com ⌄"). Set `inline` to render
 * a compact helper line meant to sit directly under a form field.
 */
@Component({
  selector: "environment-selector",
  templateUrl: "environment-selector.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, IconModule, LinkModule, MenuModule, TypographyModule],
  host: {
    "[class]": "hostClasses()",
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

  /** The i18n key for the text shown before the server name. */
  readonly label = input<EnvironmentSelectorLabel>("accessing");

  /** Renders a compact helper line for use directly under a form field, instead of the footer style. */
  readonly inline = input(false, { transform: booleanAttribute });

  /**
   * Shows the environment as plain text without letting the user change it. `isReadOnly` rendering is only
   * implemented for `inline`; combining it with the footer style is unsupported (to show a readonly
   * environment in the footer, use a `showReadonlyHostname: true` data property in the routing module).
   */
  readonly isReadOnly = input(false, { transform: booleanAttribute });

  /** Which environment to show. */
  readonly environmentSource = input<EnvironmentSelectorSource>("global");

  /** The `id` for the server button, for QA automation. */
  readonly triggerId = input<string>();

  protected readonly Region = Region;

  protected readonly showSelfHostedOption =
    this.environmentSelectorComponentService.showSelfHostedOption;

  /** A read-only selector always shows; an editable one only when the environment can be changed. */
  protected readonly visible = computed(
    () => this.isReadOnly() || this.environmentSelectorComponentService.canChangeEnvironment,
  );

  protected readonly availableRegions = toSignal(this.availableRegionsService.availableRegions$, {
    initialValue: [],
  });

  private readonly environment = toSignal(
    toObservable(this.environmentSource).pipe(
      switchMap((source) =>
        source === "activeAccount"
          ? this.environmentService.environment$
          : this.environmentService.globalEnvironment$,
      ),
    ),
  );

  /** The selected cloud region, or `undefined` when the environment is self-hosted. */
  protected readonly selectedRegion = computed(() => {
    const region = this.environment()?.getRegion();
    return this.environmentService.availableRegions().find((r) => r.key === region);
  });

  /** The server name to show: the region's domain, or for self-hosted a label or the hostname. */
  protected readonly serverName = computed(() => {
    const region = this.selectedRegion();
    if (region) {
      return region.domain;
    }

    return this.isReadOnly()
      ? this.environment()?.getHostname()
      : this.i18nService.t("selfHostedServer");
  });

  protected readonly hostClasses = computed(() =>
    this.inline() ? "tw-block tw-mt-2 tw-text-xs tw-text-fg-body" : "",
  );

  protected async toggle(option: Region) {
    if (option === Region.SelfHosted) {
      const dialogResult = await SelfHostedEnvConfigDialogComponent.open(this.dialogService);

      if (dialogResult) {
        this.toastService.showToast({
          variant: "success",
          title: "",
          message: this.i18nService.t("environmentSaved"),
        });
      }

      // Don't proceed to setEnvironment when the self-hosted dialog is cancelled
      return;
    }

    await this.environmentService.setEnvironment(option);
  }
}
