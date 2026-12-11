// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule } from "@angular/common";
import { Component, Input } from "@angular/core";
import { RouterModule } from "@angular/router";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { ViewPasswordHistoryService } from "@bitwarden/common/vault/abstractions/view-password-history.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  ButtonModule,
  CardContentComponent,
  SectionComponent,
  SectionHeaderComponent,
  SegmentedCardComponent,
  TypographyModule,
} from "@bitwarden/components";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-item-history-v2",
  templateUrl: "item-history-v2.component.html",
  imports: [
    CommonModule,
    JslibModule,
    RouterModule,
    CardContentComponent,
    SectionComponent,
    SectionHeaderComponent,
    SegmentedCardComponent,
    TypographyModule,
    ButtonModule,
  ],
})
export class ItemHistoryV2Component {
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input() cipher: CipherView;

  constructor(private viewPasswordHistoryService: ViewPasswordHistoryService) {}

  get isLogin() {
    return this.cipher.type === CipherType.Login;
  }

  protected get historyRows(): { labelKey: string; date: Date | null | undefined }[] {
    const rows: { labelKey: string; date: Date | null | undefined }[] = [
      { labelKey: "lastEdited", date: this.cipher.revisionDate },
      { labelKey: "dateCreated", date: this.cipher.creationDate },
    ];
    if (this.cipher.passwordRevisionDisplayDate) {
      rows.push({ labelKey: "datePasswordUpdated", date: this.cipher.passwordRevisionDisplayDate });
    }
    return rows;
  }

  /**
   * View the password history for the cipher.
   */
  async viewPasswordHistory() {
    await this.viewPasswordHistoryService.viewPasswordHistory(this.cipher);
  }
}
