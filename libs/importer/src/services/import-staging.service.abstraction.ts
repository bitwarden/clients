import { Observable } from "rxjs";

import { ImportType } from "../models/import-options";
import { ImportResult } from "../models/import-result";
import { UpgradeImportType } from "../models/import-upgrade-options";
import { ImportedFile } from "../models/imported-file";
import { OnePasswordAccountDetails, OnePasswordSignIn } from "../models/onepassword-account";
import { SdkImportCredentials } from "../sdk";

import { ItemTypeCounts } from "./item-type-counts";

/** A parsed import, staged for passing to a specific vault.
 * In memory only: it holds decrypted vault data and credentials. */
export type StagedImport =
  | {
      kind: "file";
      importType: UpgradeImportType;
      format: UpgradeImportType;
      contents: string;
      filePassword: string | null;
      itemTypeCounts: ItemTypeCounts | undefined;
      /** Set when the user picked a file, so the confirmation can remind them to delete it. */
      importedFile?: ImportedFile;
    }
  /** Fetched and converted without an organization*/
  | { kind: "parsed"; importType: UpgradeImportType; result: ImportResult }
  /** Parsed and written by the SDK in one call, so the file and credentials wait for location */
  | {
      kind: "sdk";
      format: ImportType;
      file: Uint8Array;
      credentials: SdkImportCredentials;
      importedFile?: ImportedFile;
    }
  /** Signed in and written by the SDK in one call, so the account waits for location */
  | { kind: "onepassword"; account: OnePasswordAccountDetails; signIn: OnePasswordSignIn };

/** A KeePass import the SDK rejected on the location step, handed back to the step that chose the
 *  file so the user can fix it. In memory only: it holds the file, key file and password. */
export interface FileStepReturn {
  format: ImportType;
  file: { name: string; bytes: Uint8Array };
  password: string;
  keyFile: { name: string; bytes: Uint8Array } | null;
  /** Which field shows the error, and the key and arguments of its message. */
  error: { field: "file" | "kdbxPassword"; messageKey: string; args?: string[] };
}

/** A 1Password import the SDK refused on the location step, handed back to the account step so the
 *  user can fix it. In memory only: it holds the Secret Key. */
export interface OnePasswordStepReturn {
  account: OnePasswordAccountDetails;
  /** The screen that shows the error, with the message already localized. */
  error:
    | { screen: "account"; field: "email" | "signInAddress"; message: string }
    | {
        screen: "credentials";
        secretKey: string;
        rejection: { field?: "secretKey"; message: string };
      };
}

export abstract class ImportStagingServiceAbstraction {
  abstract readonly staged$: Observable<StagedImport | undefined>;
  abstract current(): StagedImport | undefined;
  abstract stage(staged: StagedImport): void;
  /** Drops everything staged and zeroes the file and key-file bytes. */
  abstract clear(): void;
  /** Kept apart from the staged import: leaving the location step clears that, not this. */
  abstract returnToFileStep(state: FileStepReturn): void;
  /** Hands the returned import over once; the caller zeroes its bytes after use. */
  abstract takeFileStepReturn(): FileStepReturn | undefined;
  /** Zeroes and drops a returned import nobody took. */
  abstract discardFileStepReturn(): void;
  /** Kept apart from the staged import, like the KeePass return. */
  abstract returnToOnePasswordStep(state: OnePasswordStepReturn): void;
  /** Hands the returned account over once. */
  abstract takeOnePasswordStepReturn(): OnePasswordStepReturn | undefined;
  abstract discardOnePasswordStepReturn(): void;
}
