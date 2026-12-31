import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { Observable } from "rxjs";

import {
  ButtonModule,
  CopyClickDirective,
  DIALOG_DATA,
  DialogModule,
  DialogService,
  FormFieldModule,
  IconButtonModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SecretDetailState } from "./secret-detail.service";

export interface SecretViewDialogParams {
  /** The secret to show; the dialog subscribes once. */
  secret$: Observable<SecretDetailState>;
}

/**
 * Read-only view of one secret, like the web vault's "View secret" dialog. The value stays
 * masked until revealed; copying goes through the platform clipboard, which clears it after
 * the user's clipboard timeout.
 */
@Component({
  templateUrl: "./secret-view-dialog.component.html",
  imports: [
    ButtonModule,
    CopyClickDirective,
    DialogModule,
    FormFieldModule,
    I18nPipe,
    IconButtonModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecretViewDialogComponent {
  private readonly params = inject<SecretViewDialogParams>(DIALOG_DATA);

  protected readonly state = toSignal(this.params.secret$, {
    initialValue: { status: "loading" } satisfies SecretDetailState,
  });
  protected readonly secret = computed(() => {
    const state = this.state();
    return state.status === "loaded" ? state.secret : undefined;
  });
  protected readonly revealed = signal(false);

  static open(dialogService: DialogService, params: SecretViewDialogParams) {
    return dialogService.open<unknown, SecretViewDialogParams>(SecretViewDialogComponent, {
      data: params,
    });
  }
}
