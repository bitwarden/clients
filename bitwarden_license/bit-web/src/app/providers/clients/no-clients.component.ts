import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from "@angular/core";

import { GearIcon } from "@bitwarden/assets/svg";
import { StatusLockupComponent } from "@bitwarden/components";
import { SharedOrganizationModule } from "@bitwarden/web-vault/app/admin-console/organizations/shared";

@Component({
  selector: "app-no-clients",
  imports: [SharedOrganizationModule, StatusLockupComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bit-status-lockup>
      <bit-svg slot="graphic" [content]="icon"></bit-svg>
      <div slot="title">{{ "noClients" | i18n }}</div>
      <a
        *ngIf="showAddOrganizationButton"
        id="no-clients_button_add-organization"
        [disabled]="disableAddOrganizationButton"
        type="button"
        bitButton
        buttonType="primary"
        startIcon="bwi-plus"
        (click)="addNewOrganization()"
        slot="button"
      >
        {{ "addNewOrganization" | i18n }}
      </a>
    </bit-status-lockup>
  `,
})
export class NoClientsComponent {
  readonly icon = GearIcon;
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input() showAddOrganizationButton = true;
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input() disableAddOrganizationButton = false;
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-output-emitter-ref
  @Output() addNewOrganizationClicked = new EventEmitter();

  readonly addNewOrganization = () => this.addNewOrganizationClicked.emit();
}
