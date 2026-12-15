import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { EMPTY, from, fromEvent, of } from "rxjs";
import { catchError, map, switchMap } from "rxjs/operators";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { BadgeComponent, ButtonModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  DesktopAutofillService,
  PasskeyProviderState,
} from "../../../../autofill/services/desktop-autofill.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";
import { SettingsRowComponent } from "../shared/settings-row.component";

export const PASSKEY_SETTINGS = {
  passkeyProvider: {
    id: "passkeyProvider",
    labelKey: "passkeyProvider",
    descriptionKey: "passkeyProviderDesc",
    keywords: ["manageInSystemSettings"],
    setup: () => {
      const desktopAutofillService = inject(DesktopAutofillService);
      return {
        // Registration has no observable, so it is re-read whenever the user starts a search.
        visible: toSignal(
          inject(SettingsSearchRefresh).refreshes$.pipe(
            switchMap(() =>
              from(desktopAutofillService.getPasskeyProviderState()).pipe(
                map((state) => state.registered),
                catchError(() => of(false)),
              ),
            ),
          ),
          { initialValue: false },
        ),
      };
    },
  },
} satisfies Record<string, SettingDeclaration>;

/**
 * The Passkeys card: whether Bitwarden is the OS passkey provider, with a button to change it.
 * Shown only when the app is registered with the OS.
 */
@Component({
  selector: "app-passkey-provider-section",
  templateUrl: "passkey-provider-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BadgeComponent, ButtonModule, I18nPipe, SettingsRowComponent],
})
export class PasskeyProviderSectionComponent implements OnInit {
  protected readonly settings = PASSKEY_SETTINGS;

  private readonly desktopAutofillService = inject(DesktopAutofillService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly logService = inject(LogService);

  protected readonly passkeyProviderState = signal<PasskeyProviderState | undefined>(undefined);
  protected readonly showPasskeyProviderSetting = computed(
    () => this.passkeyProviderState()?.registered === true,
  );

  async ngOnInit() {
    await this.loadPasskeyProviderSetting();
  }

  protected async managePasskeyProvider() {
    try {
      if (!this.passkeyProviderState()?.enabled) {
        const enabled = await this.desktopAutofillService.requestEnableCredentialProvider();
        if (enabled !== undefined) {
          this.passkeyProviderState.set({ registered: true, enabled });
          return;
        }
      }
      await this.desktopAutofillService.openCredentialProviderSettings();
    } catch (e) {
      this.logService.error("Failed to manage passkey provider", e);
    }
  }

  /**
   * Shows the passkey provider setting if the app is registered with the OS, and keeps its status
   * up to date when the window regains focus, e.g. after the user changes it in system settings.
   */
  private async loadPasskeyProviderSetting() {
    try {
      this.passkeyProviderState.set(
        await this.desktopAutofillService.refreshPasskeyProviderState(),
      );
    } catch (e) {
      this.logService.error("Failed to load passkey provider setting", e);
      return;
    }
    if (!this.showPasskeyProviderSetting()) {
      return;
    }

    fromEvent(window, "focus")
      .pipe(
        // Catch inside `switchMap` so one failed refresh doesn't stop later ones.
        switchMap(() =>
          from(this.desktopAutofillService.getPasskeyProviderState()).pipe(
            catchError((e: unknown) => {
              this.logService.error("Failed to refresh passkey provider state", e);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((state) => this.passkeyProviderState.set(state));
  }
}
