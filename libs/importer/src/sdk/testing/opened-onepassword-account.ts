import { mock, MockProxy } from "jest-mock-extended";

import { UserId } from "@bitwarden/common/types/guid";
import { CipherTypeCount, OnePasswordAccount } from "@bitwarden/sdk-internal";

import { OpenedOnePasswordAccount } from "../onepassword-account";

/** A stand-in for the SDK's account handle that records being freed. */
export function onePasswordHandle(
  contents: { itemCounts?: CipherTypeCount[] } = {},
): MockProxy<OnePasswordAccount> {
  const handle = mock<OnePasswordAccount>();
  handle.item_counts.mockReturnValue(contents.itemCounts ?? []);
  return handle;
}

/** An opened account over a stand-in handle, opened for `userId`. */
export function openedOnePasswordAccount(
  handle: OnePasswordAccount = onePasswordHandle(),
  userId: UserId = "user-1" as UserId,
): OpenedOnePasswordAccount {
  return new OpenedOnePasswordAccount(handle, userId);
}
