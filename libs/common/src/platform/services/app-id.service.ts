import { VaultStorage } from "@bitwarden/storage-core";

import { AppIdService as AppIdServiceAbstraction } from "../abstractions/app-id.service";
import { LogService } from "../abstractions/log.service";
import { Utils } from "../misc/utils";

export const APP_ID_KEY = "global_applicationId_appId";
export const ANONYMOUS_APP_ID_KEY = "global_applicationId_appId";

/**
 * Reads and creates the installation's application id through the `VaultStorage` contract
 * (ADR-0001). A read that fails rejects with a `VaultStorageError`; it is never treated as a
 * missing id, so a storage failure cannot cause a new id to be generated.
 */
export class AppIdService implements AppIdServiceAbstraction {
  constructor(
    private readonly vaultStorage: VaultStorage,
    private readonly logService: LogService,
  ) {}

  async getAppId(): Promise<string> {
    this.logService.info("Retrieving application id");
    return await this.getEnsuredValue(APP_ID_KEY);
  }

  async getAnonymousAppId(): Promise<string> {
    return await this.getEnsuredValue(ANONYMOUS_APP_ID_KEY);
  }

  private async getEnsuredValue(key: string) {
    let value = await this.vaultStorage.get<string>(key);

    if (value == null) {
      value = Utils.newGuid();
      await this.vaultStorage.save(key, value);
    }

    return value;
  }
}
