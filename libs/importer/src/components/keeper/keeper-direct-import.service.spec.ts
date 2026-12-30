import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";

import { KeeperRegion } from "../../importers/keeper/access/enums";
import type { Vault } from "../../importers/keeper/access/vault";
import { loadKeeperVault } from "../../importers/keeper/load-keeper-vault";

import { KeeperDirectImportUIService } from "./keeper-direct-import-ui.service";
import { KeeperDirectImportService } from "./keeper-direct-import.service";

jest.mock("../../importers/keeper/load-keeper-vault");

describe("KeeperDirectImportService", () => {
  const emptyVault = mock<Vault>({ getItems: () => [], getErrors: () => [] });

  let open: jest.Mock;
  let uiService: MockProxy<KeeperDirectImportUIService>;
  let service: KeeperDirectImportService;

  beforeEach(() => {
    open = jest.fn().mockResolvedValue(emptyVault);
    jest.mocked(loadKeeperVault).mockResolvedValue({ open } as unknown as typeof Vault);
    uiService = mock<KeeperDirectImportUIService>();
    const configService = mock<ConfigService>();
    configService.getFeatureFlag.mockResolvedValue(false);

    TestBed.configureTestingModule({
      providers: [
        { provide: KeeperDirectImportUIService, useValue: uiService },
        { provide: ConfigService, useValue: configService },
        { provide: LogService, useValue: mock<LogService>() },
      ],
    });
    service = TestBed.inject(KeeperDirectImportService);
  });

  it("opens the Keeper vault through the loader and converts it", async () => {
    const { result } = await service.handleImport("user@example.com", KeeperRegion.Eu, undefined);

    expect(open).toHaveBeenCalledWith("user@example.com", {
      ui: uiService,
      region: KeeperRegion.Eu,
    });
    expect(result.success).toBe(true);
    expect(uiService.reset).toHaveBeenCalled();
  });

  it("resets the UI when the vault fails to open", async () => {
    open.mockRejectedValue(new Error("login failed"));

    await expect(
      service.handleImport("user@example.com", KeeperRegion.Us, undefined),
    ).rejects.toThrow("login failed");
    expect(uiService.reset).toHaveBeenCalled();
  });
});
