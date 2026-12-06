import { UserId } from "@bitwarden/common/types/guid";
import {
  CipherTypeCount,
  Credentials as OnePasswordCredentials,
  ImportOptions,
  ImportSummary,
  OnePasswordSsoUi,
  OnePasswordTwoFactorUi,
  SkippedItem,
  SkippedVault,
  SsoCredentials as OnePasswordSsoCredentials,
} from "@bitwarden/sdk-internal";

/** A signed-in, downloaded 1Password account waiting for a destination, as the SDK returns it. */
export interface OnePasswordAccountHandle {
  skipped_vaults(): SkippedVault[];
  skipped_items(): SkippedItem[];
  item_counts(): CipherTypeCount[];
  free(): void;
}

/**
 * The importer methods that open a 1Password account and submit it as two calls. This describes
 * them until the SDK build that adds them is the one pinned.
 */
export interface OnePasswordSplitImporter {
  open_onepassword_account(
    credentials: OnePasswordCredentials,
    two_factor: OnePasswordTwoFactorUi,
  ): Promise<OnePasswordAccountHandle>;
  open_onepassword_account_sso(
    credentials: OnePasswordSsoCredentials,
    ui: OnePasswordSsoUi,
  ): Promise<OnePasswordAccountHandle>;
  /** Consumes `account`, whether or not the submit succeeds. */
  submit_onepassword_account(
    account: OnePasswordAccountHandle,
    options: ImportOptions,
  ): Promise<ImportSummary>;
}

/**
 * A 1Password account that was signed in to and downloaded for the user, held until they pick where
 * it goes. It holds the SDK's copy of the vault, so it is released when the import is left, and
 * handed to the SDK once to submit. The SDK consumes it then, which makes it unusable afterwards.
 * In memory only.
 */
export class OpenedOnePasswordAccount {
  private spent = false;

  /** The vaults and items the SDK could not import. */
  readonly skippedCount: number;
  /** How many items of each type the account holds, before a destination restricts any. */
  readonly itemCounts: CipherTypeCount[];

  constructor(
    private readonly handle: OnePasswordAccountHandle,
    /** The user it was opened for: only they may submit it. */
    readonly userId: UserId,
  ) {
    try {
      this.skippedCount = handle.skipped_vaults().length + handle.skipped_items().length;
      this.itemCounts = handle.item_counts();
    } catch (error) {
      handle.free();
      throw error;
    }
  }

  /** Whether it was handed to the SDK or released, so it can't be submitted again. */
  get consumed(): boolean {
    return this.spent;
  }

  /** Hands the SDK account over to be submitted, once. */
  take(): OnePasswordAccountHandle {
    if (this.spent) {
      throw new Error("The 1Password account was already submitted or released.");
    }
    this.spent = true;
    return this.handle;
  }

  /** Frees the SDK's copy of the vault, unless it was already handed over. */
  release(): void {
    if (this.spent) {
      return;
    }
    this.spent = true;
    this.handle.free();
  }
}
