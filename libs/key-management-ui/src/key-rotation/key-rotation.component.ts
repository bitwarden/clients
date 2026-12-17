import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { ButtonModule, DialogService } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { KeyRotationDialogComponent } from "./key-rotation-dialog.component";

@Component({
  selector: "app-user-key-rotation",
  templateUrl: "key-rotation.component.html",
  imports: [I18nPipe, ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KeyRotationComponent {
  private readonly dialogService = inject(DialogService);

  protected openKeyRotationDialog() {
    KeyRotationDialogComponent.open(this.dialogService);
  }
}
