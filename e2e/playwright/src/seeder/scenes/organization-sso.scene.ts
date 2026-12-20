import { SceneTemplate } from "../scene";

/** The server's `Bit.Core.Auth.Enums.MemberDecryptionType`, which the SeederApi reads as numbers. */
export const MemberDecryptionType = Object.freeze({
  MasterPassword: 0,
  KeyConnector: 1,
  TrustedDeviceEncryption: 2,
} as const);
export type MemberDecryptionType = (typeof MemberDecryptionType)[keyof typeof MemberDecryptionType];

/** See `OrganizationSsoScene.Request` in the server's util/Seeder/Scenes. */
export type OrganizationSsoArgs = {
  organizationId: string;
  /** The organization's SSO identifier. Mangled by the server. */
  identifier: string;
  /**
   * With `TrustedDeviceEncryption`, the server also turns on the single organization, account
   * recovery administration (with automatic enrollment) and require SSO policies.
   */
  memberDecryptionType?: MemberDecryptionType;
  /** The OpenID Connect identity provider. The server does not contact it when it seeds. */
  authority: string;
  clientId: string;
  clientSecret: string;
};

/** See `OrganizationSsoSceneResult` in the server's util/Seeder/Scenes. */
export type OrganizationSsoResult = {
  identifier: string;
};

/** An OpenID Connect SSO configuration for an existing organization, which turns on its SSO. */
export class OrganizationSsoScene extends SceneTemplate<
  OrganizationSsoArgs,
  OrganizationSsoResult
> {
  readonly template = "OrganizationSsoScene";
}
