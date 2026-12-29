import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

/** The active account, unless a test switches. */
export const USER = "8a2c39a4-6f7e-4d4b-9a5b-1c2d3e4f5a6b" as UserId;
export const OTHER_USER = "1f0e9d8c-7b6a-4958-8473-625140392817" as UserId;
export const USERS = [USER, OTHER_USER];
/** The number of the one item in the vault of {@link OTHER_USER}. */
export const OTHER_USER_ITEM = 99;
export const FOLDER = "5d3b1f7e-9c2a-4e6d-8b0f-1a2b3c4d5e6f";

export const START_TIME = new Date("2026-01-01T00:00:00.000Z").getTime();

/** What a test sees of an item, as one comparable string. */
export type ItemSummary = string;

export function itemId(item: number): CipherId {
  return `00000000-0000-4000-8000-${String(item).padStart(12, "0")}` as CipherId;
}

export function summarize(id: string, name: string, folderId?: string | null): ItemSummary {
  return `${id}|${name}|${folderId ?? ""}`;
}

/** The view a user saves in the edit form. */
export function editedView(item: number): CipherView {
  const view = new CipherView();
  view.id = itemId(item);
  view.name = "edited";
  view.edit = true;
  return view;
}
