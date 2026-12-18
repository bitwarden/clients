import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { EMPTY, from, fromEvent } from "rxjs";
import { catchError, switchMap } from "rxjs/operators";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { BadgeComponent, ButtonModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  DesktopAutofillService,
  PasskeyProviderState,
} from "../../../../autofill/services/desktop-autofill.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";
import { SettingsActionComponent } from "../shared/settings-action.component";

export const PASSKEY_SETTINGS = {
  passkeyProvider: {
    id: "passkeyProvider",
    labelKey: "passkeyProvider",
    descriptionKey: "passkeyProviderDesc",
    keywords: ["manageInSystemSettings"],
  },
} satisfies Record<string, SettingDeclaration>;

/**
 * The Passkeys section: whether Bitwarden is the OS passkey provider, with a button to change it.
 * The section's setup shows it only when the app is registered with the OS.
 */
@Component({
  selector: "app-passkey-provider-section",
  templateUrl: "passkey-provider-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BadgeComponent, ButtonModule, I18nPipe, SettingsActionComponent],
})
export class PasskeyProviderSectionComponent implements OnInit {
  protected readonly settings = PASSKEY_SETTINGS;

  private readonly desktopAutofillService = inject(DesktopAutofillService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly logService = inject(LogService);
  private readonly stateRefresh = inject(SettingsSearchRefresh);

  protected readonly passkeyProviderState = signal<PasskeyProviderState | undefined>(undefined);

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
   * Reads whether the app is registered with the OS and refreshes the settings state, which shows
   * the setting. While registered, keeps the status up to date when the window regains focus, e.g.
   * after the user changes it in system settings.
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
    this.stateRefresh.refresh();
    if (!this.passkeyProviderState()?.registered) {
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
