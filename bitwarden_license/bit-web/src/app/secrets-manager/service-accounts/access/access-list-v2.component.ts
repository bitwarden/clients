// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Component, EventEmitter, Input, Output, signal, viewChild } from "@angular/core";

import { NoResults } from "@bitwarden/assets/svg";
import { AccessTokenView } from "@bitwarden/bit-sm";
import { BitTableV2Component, defineTable, SelectionConfig } from "@bitwarden/components";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "sm-access-list-v2",
  templateUrl: "./access-list-v2.component.html",
  standalone: false,
})
export class AccessListV2Component {
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input()
  get tokens(): AccessTokenView[] {
    return this._tokens;
  }
  set tokens(secrets: AccessTokenView[]) {
    this.tableRef()?.selectionModel()?.clear();
    this._tokens = secrets;
    this.rows.set(secrets ?? []);
  }
  private _tokens: AccessTokenView[];

  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-output-emitter-ref
  @Output() newAccessTokenEvent = new EventEmitter();
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-output-emitter-ref
  @Output() revokeAccessTokensEvent = new EventEmitter<AccessTokenView[]>();

  private readonly tableRef = viewChild<BitTableV2Component<AccessTokenView>>(BitTableV2Component);
  private readonly rows = signal<AccessTokenView[]>([]);
  protected readonly table = defineTable<AccessTokenView, "status" | "actions">(this.rows);
  protected readonly selectionConfig: SelectionConfig<AccessTokenView> = { multiple: true };
  protected readonly selected = signal<readonly AccessTokenView[]>([]);

  private readonly EXPIRING_SOON_DAYS = 7;
  readonly noItemsIcon = NoResults;

  protected getTokenStatus(token: AccessTokenView): "expired" | "expiringSoon" | "active" {
    if (token.expireAt == null) {
      return "active";
    }
    const now = new Date();
    if (token.expireAt < now) {
      return "expired";
    }
    if (token.expireAt < new Date(now.getTime() + this.EXPIRING_SOON_DAYS * 24 * 60 * 60 * 1000)) {
      return "expiringSoon";
    }
    return "active";
  }

  protected sortByStatus = (a: AccessTokenView, b: AccessTokenView): number => {
    const order = { active: 0, expiringSoon: 1, expired: 2 };
    return order[this.getTokenStatus(a)] - order[this.getTokenStatus(b)];
  };

  protected sortByExpireAt = (a: AccessTokenView, b: AccessTokenView): number => {
    if (a.expireAt == null && b.expireAt == null) {
      return 0;
    }
    if (a.expireAt == null) {
      return 1;
    }
    if (b.expireAt == null) {
      return -1;
    }
    return a.expireAt.getTime() - b.expireAt.getTime();
  };

  protected readonly revokeSelected = () => {
    this.revokeAccessTokensEvent.emit([...this.selected()]);
  };
}
