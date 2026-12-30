import { OnePasswordSignInDomain } from "../sdk";

/** The 1Password account to import, as entered on the account details screen. */
export interface OnePasswordAccountDetails {
  email: string;
  subdomain: string;
  domain: OnePasswordSignInDomain;
}

/** How the account signs in. The password variant holds the Secret Key and password, which stay
 *  in memory only. */
export type OnePasswordSignIn =
  { method: "password"; secretKey: string; password: string } | { method: "sso" };
