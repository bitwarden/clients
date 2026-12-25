import { Injectable, inject } from "@angular/core";

import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";

import { KeeperRegion } from "../../importers/keeper/access/enums";
import type { ClientOptions } from "../../importers/keeper/access/models/client-options";
import {
  KeeperDirectImporter,
  KeeperDirectImportResult,
} from "../../importers/keeper/keeper-direct-importer";
import { loadKeeperVault } from "../../importers/keeper/load-keeper-vault";

import { KeeperDirectImportUIService } from "./keeper-direct-import-ui.service";

@Injectable({
  providedIn: "root",
})
export class KeeperDirectImportService {
  private readonly keeperDirectImportUIService = inject(KeeperDirectImportUIService);
  private readonly configService = inject(ConfigService);
  private readonly logService = inject(LogService);

  private inFlight: Promise<KeeperDirectImportResult> | undefined;

  async handleImport(
    email: string,
    region: KeeperRegion,
    organizationId: OrganizationId | undefined,
  ): Promise<KeeperDirectImportResult> {
    if (this.inFlight !== undefined) {
      return this.inFlight;
    }

    this.keeperDirectImportUIService.setEmail(email);

    const options: ClientOptions = {
      ui: this.keeperDirectImportUIService,
      region,
    };

    this.inFlight = (async () => {
      try {
        const Vault = await loadKeeperVault();
        const vault = await Vault.open(email, options);
        const importer = new KeeperDirectImporter(this.configService, this.logService);
        if (organizationId !== undefined) {
          importer.organizationId = organizationId;
        }
        return await importer.convertVaultToImportResult(vault);
      } finally {
        this.inFlight = undefined;
        this.keeperDirectImportUIService.reset();
      }
    })();

    return this.inFlight;
  }
}
