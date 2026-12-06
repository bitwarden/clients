import { UserId } from "@bitwarden/common/types/guid";
import { CipherTypeCount, SkippedItem, SkippedVault } from "@bitwarden/sdk-internal";

import { OnePasswordAccountHandle, OpenedOnePasswordAccount } from "../onepassword-account";

/** A stand-in for the SDK's account handle that records being freed. */
export function onePasswordHandle(
  contents: {
    skippedVaults?: SkippedVault[];
    skippedItems?: SkippedItem[];
    itemCounts?: CipherTypeCount[];
  } = {},
): jest.Mocked<OnePasswordAccountHandle> {
  return {
    skipped_vaults: jest.fn().mockReturnValue(contents.skippedVaults ?? []),
    skipped_items: jest.fn().mockReturnValue(contents.skippedItems ?? []),
    item_counts: jest.fn().mockReturnValue(contents.itemCounts ?? []),
    free: jest.fn(),
  };
}

/** An opened account over a stand-in handle, opened for `userId`. */
export function openedOnePasswordAccount(
  handle: OnePasswordAccountHandle = onePasswordHandle(),
  userId: UserId = "user-1" as UserId,
): OpenedOnePasswordAccount {
  return new OpenedOnePasswordAccount(handle, userId);
}
