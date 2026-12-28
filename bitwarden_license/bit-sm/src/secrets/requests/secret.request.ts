// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { SecretAccessPoliciesRequest } from "../../shared/access-policies/models/requests/secret-access-policies.request";

export class SecretRequest {
  key: string;
  value: string;
  note: string;
  projectIds?: string[];
  accessPoliciesRequests: SecretAccessPoliciesRequest;
  valueChanged?: boolean;
  /** When the secret expires, as a UTC date string. Null removes the date. */
  expiresAt?: string | null;
  /** Update only. The server leaves the stored date alone unless this is true. */
  expiresAtChanged?: boolean;
}
