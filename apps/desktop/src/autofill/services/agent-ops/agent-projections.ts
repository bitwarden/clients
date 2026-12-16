import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { CipherType, toCipherTypeName } from "@bitwarden/common/vault/enums";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";

import { sanitizeAgentText } from "./agent-text";

const MAX_HOSTNAMES = 10;
const MAX_FIELDS = 50;

/**
 * What an agent may learn about a vault object. Every projection builds its result one property
 * at a time. Never spread a view into one, so a field added to a view later stays out until
 * someone decides it belongs here. Ids and date values pass through unsanitized, so they must
 * come from the desktop's own vault objects and never from agent input.
 */
export type CipherSummary = {
  id: string;
  name: string;
  type: string;
  folderId: string | null;
  organizationId: string | null;
  collectionIds: string[];
  hostnames: string[];
  favorite: boolean;
  revisionDate: string | null;
  hasTotp: boolean;
  reprompt: boolean;
  deleted: boolean;
};

export type CipherDetail = CipherSummary & {
  /** Present for logins only. The user decided a username may be shown to the agent. */
  username?: string;
  /** Names and types of custom fields. The values never leave the vault. */
  fieldNames: { name: string; type: number }[];
  /** Present for cards only. */
  cardBrand?: string;
  /** Present for identities only. */
  identityName?: string;
};

export type FolderProjection = {
  id: string | null;
  name: string;
  revisionDate: string | null;
};

export type SendProjection = {
  id: string;
  name: string;
  type: "text" | "file";
  revisionDate: string | null;
  deletionDate: string | null;
  expirationDate: string | null;
  maxAccessCount: number | null;
  accessCount: number;
  hasPassword: boolean;
  disabled: boolean;
};

export function projectCipherSummary(cipher: CipherView): CipherSummary {
  const hostnames: string[] = [];
  for (const uri of cipher.login?.uris ?? []) {
    const hostname = sanitizeAgentText(uri.hostname);
    if (hostname !== "" && !hostnames.includes(hostname) && hostnames.length < MAX_HOSTNAMES) {
      hostnames.push(hostname);
    }
  }
  return {
    id: cipher.id,
    name: sanitizeAgentText(cipher.name),
    type: toCipherTypeName(cipher.type) ?? "Unknown",
    folderId: cipher.folderId ?? null,
    organizationId: cipher.organizationId ?? null,
    collectionIds: [...(cipher.collectionIds ?? [])],
    hostnames,
    favorite: cipher.favorite === true,
    revisionDate: isoDate(cipher.revisionDate),
    hasTotp: cipher.type === CipherType.Login && (cipher.login?.totp ?? "") !== "",
    reprompt: cipher.reprompt !== CipherRepromptType.None,
    deleted: cipher.deletedDate != null,
  };
}

export function projectCipherDetail(cipher: CipherView): CipherDetail {
  const detail: CipherDetail = {
    ...projectCipherSummary(cipher),
    fieldNames: (cipher.fields ?? []).slice(0, MAX_FIELDS).map((field) => ({
      name: sanitizeAgentText(field.name),
      type: field.type,
    })),
  };
  if (cipher.type === CipherType.Login) {
    detail.username = sanitizeAgentText(cipher.login?.username);
  } else if (cipher.type === CipherType.Card) {
    detail.cardBrand = sanitizeAgentText(cipher.card?.brand);
  } else if (cipher.type === CipherType.Identity) {
    detail.identityName = sanitizeAgentText(
      [cipher.identity?.firstName, cipher.identity?.lastName].filter((part) => part).join(" "),
    );
  }
  return detail;
}

export function projectFolder(folder: FolderView): FolderProjection {
  return {
    id: folder.id === "" ? null : folder.id,
    name: sanitizeAgentText(folder.name),
    revisionDate: isoDate(folder.revisionDate),
  };
}

/** Carries neither the text nor the access link; the user reads those in the app. */
export function projectSend(send: SendView): SendProjection {
  return {
    id: send.id,
    name: sanitizeAgentText(send.name),
    type: send.type === SendType.File ? "file" : "text",
    revisionDate: isoDate(send.revisionDate),
    deletionDate: isoDate(send.deletionDate),
    expirationDate: isoDate(send.expirationDate),
    maxAccessCount: send.maxAccessCount ?? null,
    accessCount: send.accessCount,
    hasPassword: send.authType === AuthType.Password || (send.password ?? "") !== "",
    disabled: send.disabled === true,
  };
}

function isoDate(value: Date | string | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
