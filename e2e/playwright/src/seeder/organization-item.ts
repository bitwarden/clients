import { randomUUID } from "node:crypto";

import { Account } from "../credentials";

import { Play } from "./play";
import { OrganizationCollectionScene } from "./scenes/organization-collection.scene";
import { OrganizationLoginCipherScene } from "./scenes/organization-login-cipher.scene";
import { PlanType, SingleOrganizationScene } from "./scenes/single-organization.scene";
import { seededAccount, SingleUserScene } from "./scenes/single-user.scene";

export type OrganizationItem = {
  /** The organization's owner, who can read the item. */
  owner: Account;
  cipherId: string;
  name: string;
  password: string;
};

const SHARED_FOLDER = "Team logins";
const ITEM = "Team database";
const ITEM_PASSWORD = "organization-item-password";

/**
 * A login owned by an organization, in a shared folder its owner manages. The organization key
 * encrypts it, so reading it needs the organization's keys, not only the owner's own.
 */
export async function seedOrganizationItem(play: Play): Promise<OrganizationItem> {
  const owner = await play.scene(
    new SingleUserScene({ email: "org-owner@example.com", password: randomUUID() }),
  );
  const organization = await play.scene(
    new SingleOrganizationScene({
      ownerUserId: owner.result.userId,
      planType: PlanType.EnterpriseAnnually,
      name: "Team org",
      domain: "team.example.com",
      seats: 1,
    }),
  );
  const { organizationId, organizationKeyB64, organizationUserId } = organization.result;

  const sharedFolder = await play.scene(
    new OrganizationCollectionScene({
      organizationId,
      organizationKeyB64,
      name: SHARED_FOLDER,
      users: [{ id: organizationUserId, readOnly: false, hidePasswords: false, manage: true }],
    }),
  );
  const item = await play.scene(
    new OrganizationLoginCipherScene({
      userId: owner.result.userId,
      organizationId,
      organizationKeyB64,
      name: ITEM,
      password: ITEM_PASSWORD,
      collectionIds: [sharedFolder.result.collectionId],
    }),
  );

  return {
    owner: seededAccount(owner),
    cipherId: item.result.cipherId,
    name: ITEM,
    password: ITEM_PASSWORD,
  };
}
