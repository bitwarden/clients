// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { ApiKeyKind } from "../requests/api-key-kind";

export class AccessTokenView {
  id: string;
  name: string;
  scopes: string[];
  kind: ApiKeyKind = ApiKeyKind.AccessToken;
  expireAt?: Date;
  creationDate: Date;
  revisionDate: Date;
}
