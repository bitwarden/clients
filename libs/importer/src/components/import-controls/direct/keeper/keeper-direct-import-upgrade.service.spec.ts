import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";

import { KeeperRegion } from "../../../../importers/keeper/access/enums";
import type { Ui } from "../../../../importers/keeper/access/ui";
import type { Vault } from "../../../../importers/keeper/access/vault";
import { loadKeeperVault } from "../../../../importers/keeper/load-keeper-vault";

import { KeeperDirectImportUpgradeService } from "./keeper-direct-import-upgrade.service";

jest.mock("../../../../importers/keeper/load-keeper-vault");

describe("KeeperDirectImportUpgradeService", () => {
  it("opens the Keeper vault through the loader with the caller's UI and converts it", async () => {
    const emptyVault = mock<Vault>({ getItems: () => [], getErrors: () => [] });
    const open = jest.fn().mockResolvedValue(emptyVault);
    jest.mocked(loadKeeperVault).mockResolvedValue({ open } as unknown as typeof Vault);
    const configService = mock<ConfigService>();
    configService.getFeatureFlag.mockResolvedValue(false);
    TestBed.configureTestingModule({
      providers: [
        { provide: ConfigService, useValue: configService },
        { provide: LogService, useValue: mock<LogService>() },
      ],
    });
    const ui = mock<Ui>();

    const { result } = await TestBed.inject(KeeperDirectImportUpgradeService).handleImport(
      "user@example.com",
      KeeperRegion.Us,
      ui,
    );

    expect(open).toHaveBeenCalledWith("user@example.com", {
      ui,
      region: KeeperRegion.Us,
      accountDeviceApproval: true,
    });
    expect(result.success).toBe(true);
  });
});
