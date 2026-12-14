import type { Vault } from "./access/vault";

/** Loads the Keeper vault client and its protobuf schemas, which are large, on first use. */
export async function loadKeeperVault(): Promise<typeof Vault> {
  return (await import("./access/vault")).Vault;
}
