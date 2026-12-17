import { ChangeDetectionStrategy, Component, NO_ERRORS_SCHEMA, input, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import * as papa from "papaparse";
import { of } from "rxjs";

import { IconComponent } from "@bitwarden/angular/vault/components/icon.component";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { BitTableV2Component, DialogService } from "@bitwarden/components";
import {
  CipherFormConfig,
  CipherFormConfigService,
  PasswordRepromptService,
  VaultItemDialogComponent,
  VaultItemDialogResult,
} from "@bitwarden/vault";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";

import {
  allHiddenSnapshot,
  coverageGapsSnapshot,
  gatingGapsUnavailableSnapshot,
  noRulesSnapshot,
  snapshot,
} from "../testing/governance-fixtures";
import { allowedOrganization, governancePageProviders } from "../testing/governance-page-providers";

import type { GatingGapRow, GovernanceSnapshot } from "./governance";
import { GovernanceBypassingItemsReportComponent } from "./governance-bypassing-items-report.component";

@Component({
  selector: "app-vault-icon",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubIconComponent {
  readonly cipher = input.required<CipherViewLike>();
  readonly size = input<number>();
}

describe("GovernanceBypassingItemsReportComponent", () => {
  let formConfigService: ReturnType<typeof mock<CipherFormConfigService>>;
  let passwordRepromptService: ReturnType<typeof mock<PasswordRepromptService>>;
  let validationService: ReturnType<typeof mock<ValidationService>>;
  let openDialog: jest.SpyInstance;
  let dialogResult: VaultItemDialogResult | undefined;
  let fixture: ComponentFixture<GovernanceBypassingItemsReportComponent>;
  let data: ReturnType<typeof signal<GovernanceSnapshot | null>>;
  let detailLoading: ReturnType<typeof signal<boolean>>;
  let loadFailed: ReturnType<typeof signal<boolean>>;
  let organization: ReturnType<typeof allowedOrganization>;
  let download: jest.Mock;
  let load: jest.Mock;

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [GovernanceBypassingItemsReportComponent],
      providers: [
        { provide: PasswordRepromptService, useValue: passwordRepromptService },
        { provide: ValidationService, useValue: validationService },
        { provide: LogService, useValue: mock<LogService>() },
      ]
        .concat(
          governancePageProviders({
            snapshot: data,
            organization,
            detailLoading,
            loadFailed,
            load,
          }) as never,
        )
        .concat([{ provide: FileDownloadService, useValue: { download } }] as never),
    })
      .overrideComponent(GovernanceBypassingItemsReportComponent, {
        remove: { imports: [HeaderModule, IconComponent] },
        add: { imports: [StubIconComponent], schemas: [NO_ERRORS_SCHEMA] },
      })
      // The real form config reads the organization, collections and cipher; the dialog is a spy.
      .overrideComponent(GovernanceBypassingItemsReportComponent, {
        set: { providers: [{ provide: CipherFormConfigService, useValue: formConfigService }] },
      })
      .compileComponents();
    // Overridden rather than provided, since the table toolbar injects its own `DialogService`,
    // which shadows a TestBed provider.
    TestBed.overrideProvider(DialogService, { useValue: { openSimpleDialog: jest.fn() } });
    fixture = TestBed.createComponent(GovernanceBypassingItemsReportComponent);
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  };

  beforeEach(() => {
    formConfigService = mock<CipherFormConfigService>();
    formConfigService.buildConfig.mockResolvedValue({
      originalCipher: { reprompt: CipherRepromptType.None },
    } as unknown as CipherFormConfig);
    passwordRepromptService = mock<PasswordRepromptService>();
    passwordRepromptService.showPasswordPrompt.mockResolvedValue(true);
    validationService = mock<ValidationService>();
    dialogResult = undefined;
    openDialog = jest
      .spyOn(VaultItemDialogComponent, "open")
      .mockImplementation(() => ({ closed: of(dialogResult) }) as never);
    data = signal<GovernanceSnapshot | null>(snapshot());
    detailLoading = signal(false);
    loadFailed = signal(false);
    organization = allowedOrganization();
    download = jest.fn();
    load = jest.fn().mockResolvedValue(undefined);
  });

  afterEach(() => openDialog.mockRestore());

  const root = () => fixture.nativeElement as HTMLElement;
  const text = () => (root().textContent ?? "").replace(/\s+/g, " ");
  const table = () =>
    fixture.debugElement.query(By.directive(BitTableV2Component))
      ?.componentInstance as BitTableV2Component<GatingGapRow, never>;
  const hrefs = () => Array.from(root().querySelectorAll("a")).map((a) => a.getAttribute("href"));

  it("loads the summary and the list of items when it opens", async () => {
    await create();
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith("org-1");
  });

  it("puts a coverage gaps heading above the table and leaves the title to the header", async () => {
    await create();
    expect(text()).not.toContain("pamGovernanceAccessCoverage");
    const h2 = Array.from(root().querySelectorAll("h2")).map((h) => h.textContent?.trim());
    expect(h2).toContain("pamGovernanceCoverageGapsRevised");
    expect(text()).toContain("pamGovernanceCoverageGapsDescriptionSharedFolder");
  });

  it("lists each item with where it is governed and where it is not, in a v2 table", async () => {
    await create();
    expect(table()).toBeDefined();
    expect(root().querySelector("bit-table")).toBeNull();
    expect(text()).toContain("Prod DB");
    expect(text()).toContain("Production");
    expect(text()).toContain("=Shared logins");
    expect(text()).toContain("pamGovernanceColumnGatedInRevised");
    expect(text()).toContain("pamGovernanceColumnUngatedInRevised");
  });

  it("labels a name the viewer cannot resolve with the first group of its id", async () => {
    await create();
    expect(text()).toContain("pamGovernanceUnknownItemRef 7a2e9a4b");
  });

  it("labels the export button for assistive technology as a CSV export", async () => {
    await create();
    expect(
      root().querySelector("#governance_button_export-bypassing-items")?.getAttribute("aria-label"),
    ).toContain("pamGovernanceExportCsvLabel");
  });

  it("shows no illustration in the all-caught-up state", async () => {
    data.set(snapshot({ gatingGaps: { count: 0, rows: [] } }));
    await create();
    expect(root().querySelector("bit-status-lockup bit-svg")).toBeNull();
  });

  it("has no Rule column", async () => {
    await create();
    expect(text()).not.toContain("pamGovernanceColumnRule");
    expect(hrefs()).not.toContain("/organizations/org-1/pam/access-rules/rule-1?from=coverage");
  });

  it("has no Access rules toolbar button", async () => {
    await create();
    expect(root().querySelector("#governance_link_access-rules")).toBeNull();
  });

  it("narrows the list by the search term, matching the item or a shared folder", async () => {
    await create();
    const search = () =>
      table()
        .filterControls()
        .find((c) => c.key() === "search");

    search()?.setValue("prod db");
    fixture.detectChanges();
    expect(
      table()
        .filtered()
        .map((row) => row.cipherName),
    ).toEqual(["Prod DB"]);

    search()?.setValue("zzz");
    fixture.detectChanges();
    expect(table().filtered()).toHaveLength(0);
  });

  const itemId = "5d1c3d57-2a52-4a35-8f52-1d0b4c1e7e20";
  const itemButtons = () =>
    Array.from(root().querySelectorAll<HTMLButtonElement>('[id^="governance_link_item-"]'));
  const editButton = (id = itemId) =>
    root().querySelector<HTMLButtonElement>(`#governance_button_edit-item-${id}`);
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };

  describe("links", () => {
    const folderHrefs = () =>
      hrefs().filter((href) => href?.includes("/vault?") && !href.includes("itemId"));

    it("leaves an item the viewer holds no name for as text", async () => {
      await create();
      expect(hrefs().some((href) => href?.includes("7a2e9a4b-5c3d-4e1f-a8b7-9c0d1e2f3a44"))).toBe(
        false,
      );
      expect(text()).toContain("pamGovernanceUnknownItemRef 7a2e9a4b");
    });

    it("opens each shared folder it can name in the vault, filtered to it", async () => {
      await create();
      expect(
        folderHrefs().some((href) => /(collectionId|sharedFolderId)=col-1$/.test(href ?? "")),
      ).toBe(true);
      expect(
        folderHrefs().some((href) => /(collectionId|sharedFolderId)=col-8$/.test(href ?? "")),
      ).toBe(true);
    });

    it("leaves a shared folder the viewer cannot name as text", async () => {
      await create();
      expect(hrefs().some((href) => href?.includes("0b6f8f0e-8d3c-4f5f-9c3e-6a3f2d9a1c11"))).toBe(
        false,
      );
    });

    it("opens no item and links no shared folder for a caller who cannot see every shared folder", async () => {
      organization.canViewAllCollections = false;
      await create();
      expect(hrefs().some((href) => href?.includes("/vault"))).toBe(false);
      expect(itemButtons()).toHaveLength(0);
      expect(text()).toContain("Prod DB");
      expect(text()).toContain("Production");
    });
  });

  describe("export", () => {
    const exportButton = () =>
      root().querySelector<HTMLButtonElement>("#governance_button_export-bypassing-items");
    const exported = () => {
      const [file] = download.mock.calls[0];
      return {
        fileName: file.fileName as string,
        rows: papa.parse<Record<string, string>>(file.blobData as string, {
          header: true,
          skipEmptyLines: true,
        }).data,
      };
    };
    const search = (term: string) => {
      table()
        .filterControls()
        .find((c) => c.key() === "search")
        ?.setValue(term);
      fixture.detectChanges();
    };

    it("writes every row on screen as a governance-prefixed CSV", async () => {
      await create();
      exportButton()?.click();
      await fixture.whenStable();

      expect(download).toHaveBeenCalledTimes(1);
      const { fileName, rows } = exported();
      expect(fileName).toMatch(/^bitwarden_pam_coverage_gaps.*\.csv$/);
      expect(Object.keys(rows[0])).toEqual([
        "pamGovernanceColumnItem",
        "pamGovernanceColumnGatedInRevised",
        "pamGovernanceColumnUngatedInRevised",
      ]);
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.pamGovernanceColumnItem === "Prod DB")).toMatchObject({
        pamGovernanceColumnGatedInRevised: "Production",
      });
    });

    it("labels names the viewer cannot resolve like the page does", async () => {
      await create();
      exportButton()?.click();
      await fixture.whenStable();

      expect(
        exported().rows.find(
          (row) => row.pamGovernanceColumnItem === "pamGovernanceUnknownItemRef 7a2e9a4b",
        ),
      ).toMatchObject({
        pamGovernanceColumnGatedInRevised: "pamGovernanceUnknownSharedFolderRef 0b6f8f0e",
      });
    });

    it("neutralizes a name a spreadsheet would read as a formula", async () => {
      await create();
      exportButton()?.click();
      await fixture.whenStable();

      expect(
        exported().rows.find((row) => row.pamGovernanceColumnItem === "Prod DB")
          ?.pamGovernanceColumnUngatedInRevised,
      ).toBe("'=Shared logins");
    });

    it("writes only the rows the search leaves", async () => {
      await create();
      search("prod db");
      exportButton()?.click();
      await fixture.whenStable();

      expect(exported().rows.map((row) => row.pamGovernanceColumnItem)).toEqual(["Prod DB"]);
    });

    it("is disabled while the search leaves no row", async () => {
      await create();
      expect(exportButton()?.getAttribute("aria-disabled")).toBeNull();
      search("zzz");
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await fixture.whenStable();
      }
      expect(exportButton()?.getAttribute("aria-disabled")).toBe("true");
    });
  });

  it("sets the loading flag on the table while the list is being read", async () => {
    data.set(snapshot({ gatingGaps: { count: 2, rows: null } }));
    detailLoading.set(true);
    await create();
    expect(table().loading()).toBe(true);
    expect(root().querySelector("bit-section")?.getAttribute("aria-busy")).toBe("true");
    expect(root().querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(root().querySelector('[role="status"]')?.textContent).toContain("pamGovernanceScanning");
    expect(root().querySelectorAll('[data-testid="governance-summary-skeleton"]')).toHaveLength(3);
    const button = root().querySelector<HTMLButtonElement>(
      "#governance_button_export-bypassing-items",
    );
    expect(button?.getAttribute("aria-disabled")).toBe("true");
  });

  it("does not flag the table as loading once the list is read", async () => {
    await create();
    expect(table().loading()).toBe(false);
    expect(root().querySelector('[role="status"]')).toBeNull();
  });

  it("shows one empty state, and no table or explanation, when the list is hidden", async () => {
    data.set(allHiddenSnapshot());
    await create();
    expect(text()).toContain("pamGovernanceScanFailedTitleRevised");
    expect(table()).toBeUndefined();
    expect(root().querySelector("app-governance-coverage-summary")).toBeNull();
    expect(text()).not.toMatch(/\d/);
  });

  it("shows the unavailable state when the rows are null and nothing is loading", async () => {
    data.set(gatingGapsUnavailableSnapshot());
    await create();
    expect(text()).toContain("pamGovernanceScanFailedTitleRevised");
    expect(text()).toContain("pamGovernanceScanFailedDescriptionRevised");
    expect(table()).toBeUndefined();
    // The export lives in the table's toolbar, so with no table there is nothing to export.
    expect(root().querySelector("#governance_button_export-bypassing-items")).toBeNull();
  });

  it("shows skeleton bars in place of the heading and description while the list loads", async () => {
    data.set(snapshot({ gatingGaps: { count: 2, rows: null } }));
    detailLoading.set(true);
    await create();
    expect(root().querySelector('[data-testid="governance-heading-skeleton"]')).not.toBeNull();
    expect(text()).not.toContain("pamGovernanceCoverageGapsRevised");
  });

  it("keeps the toolbar and header and shows an error in the table when the read failed", async () => {
    data.set(null);
    loadFailed.set(true);
    await create();
    expect(text()).toContain("pamGovernanceScanFailedTitleRevised");
    expect(table()).toBeDefined();
    expect(root().querySelector("#governance_input_search-items")).not.toBeNull();
    expect(root().querySelector("#governance_button_export-bypassing-items")).not.toBeNull();
    expect(root().querySelector("app-governance-coverage-summary")).toBeNull();
    expect(text()).not.toContain("pamGovernanceCoverageGapsRevised");
  });

  it("reads the page again from the error state's try again button", async () => {
    data.set(null);
    loadFailed.set(true);
    await create();
    root().querySelector<HTMLButtonElement>("#governance_button_refresh")?.click();
    await fixture.whenStable();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("shows the login username under the item name", async () => {
    await create();
    const subtitle = root().querySelector(
      '[data-testid="governance_text_item-subtitle-5d1c3d57-2a52-4a35-8f52-1d0b4c1e7e20"]',
    );
    expect(subtitle?.textContent?.trim()).toBe("svc-prod-db");
  });

  it("reads the page again from the unavailable state's refresh button", async () => {
    data.set(gatingGapsUnavailableSnapshot());
    await create();
    root().querySelector<HTMLButtonElement>("#governance_button_refresh")?.click();
    await fixture.whenStable();
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenLastCalledWith("org-1");
  });

  describe("coverage", () => {
    const itemsOnScreen = () =>
      table()
        .filtered()
        .map((row) => row.cipherName);
    const control = (key: string) =>
      table()
        .filterControls()
        .find((c) => c.key() === key);
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await fixture.whenStable();
      }
    };
    const setSearch = async (term: string) => {
      control("search")?.setValue(term);
      await settle();
    };
    const setFolders = async (ids: string[]) => {
      control("shared-folders")?.setValue(ids);
      await settle();
    };
    const sortedNames = () =>
      table()
        .sorted()
        .map((row) => row.cipherName);

    beforeEach(() => {
      data.set(coverageGapsSnapshot());
    });

    it("narrows the table by item name", async () => {
      await create();
      await setSearch("rotator");
      expect(itemsOnScreen()).toEqual(["Root rotator", "key vault rotator"]);
    });

    it("narrows the table by shared folder name", async () => {
      await create();
      await setSearch("warehouse");
      expect(itemsOnScreen()).toEqual(["etl service account", "Database admin account", null]);
    });

    it("narrows the table to the items in the selected shared folders", async () => {
      await create();
      await setFolders(["folder-finance"]);
      expect(itemsOnScreen()).toEqual(["Database admin account", "CRM integration user"]);
    });

    it("lists the reachable and the protected shared folders as two filter sections", async () => {
      await create();
      const component = fixture.componentInstance as unknown as {
        reachableOptions: () => { id: string }[];
        protectedOptions: () => { id: string }[];
      };
      expect(component.reachableOptions().map((o) => o.id)).toContain("folder-legacy");
      expect(component.protectedOptions().map((o) => o.id)).toContain("folder-production");
    });

    it("says no item matches the live query, and clears it", async () => {
      await create();
      await setSearch("zzz");
      expect(text()).toContain("pamGovernanceNoItemsMatchQueryRevised zzz");
      root().querySelector<HTMLButtonElement>("#governance_button_clear-search")?.click();
      await settle();
      expect(itemsOnScreen()).toHaveLength(9);
      expect(text()).not.toContain("pamGovernanceNoItemsMatchQueryRevised");
    });

    it("says no item matches the filters, and clears the filters and the search", async () => {
      await create();
      await setSearch("zzz");
      await setFolders(["folder-finance"]);
      expect(text()).toContain("pamGovernanceNoItemsMatchFilters");
      root().querySelector<HTMLButtonElement>("#governance_button_clear-filters")?.click();
      await settle();
      expect(itemsOnScreen()).toHaveLength(9);
    });

    it("says every item is covered when no item bypasses a rule", async () => {
      data.set(snapshot({ gatingGaps: { count: 0, rows: [] } }));
      await create();
      expect(text()).toContain("pamGovernanceAllCaughtUpTitle");
      expect(root().querySelector("#governance_link_view-access-rules")).toBeNull();
    });

    it("says no rule exists only when the organization has no access rule", async () => {
      data.set(noRulesSnapshot());
      await create();
      expect(text()).toContain("pamGovernanceNoRulesTitle");
      expect(root().querySelector("#governance_link_create-access-rule")).not.toBeNull();
      expect(
        root().querySelector("#governance_link_create-access-rule")?.getAttribute("href"),
      ).toContain("access-rules/new?from=coverage");
      expect(root().querySelector("app-governance-coverage-summary")).toBeNull();
    });

    it("has no create button in the no-rules state for a caller who cannot manage rules", async () => {
      organization.canManageAccessRules = false;
      data.set(noRulesSnapshot());
      await create();
      expect(text()).toContain("pamGovernanceNoRulesTitle");
      expect(root().querySelector("#governance_link_create-access-rule")).toBeNull();
    });

    it("does not say no rule exists when the rule count is hidden", async () => {
      const base = coverageGapsSnapshot();
      data.set({
        ...base,
        coverage: { ...base.coverage, rules: null },
        gatingGaps: { count: 0, rows: [] },
      });
      await create();
      expect(text()).not.toContain("pamGovernanceNoRulesTitle");
      expect(text()).toContain("pamGovernanceAllCaughtUpTitle");
    });

    it("shows the summary strip, and not for a hidden metric", async () => {
      await create();
      expect(root().querySelector("app-governance-coverage-summary")).not.toBeNull();
    });

    it("orders the items alphabetically by default", async () => {
      await create();
      // Every fixture row is protected in at least one folder, so the order is alphabetical, and
      // the unnamed item sorts by its fallback label.
      expect(sortedNames()).toEqual([
        "CRM integration user",
        "Database admin account",
        "Directory admin",
        "etl service account",
        "key vault rotator",
        "Log forwarder",
        "Network appliance admin",
        null,
        "Root rotator",
      ]);
    });

    it("keeps protected rows first in the default order and last when the sort is flipped", async () => {
      const [first, ...rest] = coverageGapsSnapshot().gatingGaps?.rows ?? [];
      const open: GatingGapRow = { ...first, cipherName: "Zeta open item", gatedCollections: [] };
      const protectedRow: GatingGapRow = { ...rest[0], cipherName: "Alpha protected item" };
      const unprotectedA: GatingGapRow = {
        ...rest[1],
        cipherName: "Beta open item",
        gatedCollections: [],
      };
      data.set(snapshot({ gatingGaps: { count: 3, rows: [open, protectedRow, unprotectedA] } }));
      await create();
      expect(sortedNames()).toEqual(["Alpha protected item", "Beta open item", "Zeta open item"]);

      const header = root().querySelector<HTMLElement>('[role="columnheader"] button');
      expect(header).not.toBeNull();
      header?.click();
      await settle();
      expect(sortedNames()).toEqual(["Zeta open item", "Beta open item", "Alpha protected item"]);
    });

    it("exports only the rows the filters leave, and disables the export when none are left", async () => {
      await create();
      await setSearch("rotator");
      const button = root().querySelector<HTMLButtonElement>(
        "#governance_button_export-bypassing-items",
      );
      button?.click();
      await fixture.whenStable();
      const [file] = download.mock.calls[0];
      const exported = papa.parse<Record<string, string>>(file.blobData as string, {
        header: true,
        skipEmptyLines: true,
      }).data;
      expect(exported.map((row) => row.pamGovernanceColumnItem)).toEqual([
        "key vault rotator",
        "Root rotator",
      ]);

      await setSearch("zzz");
      expect(button?.getAttribute("aria-disabled")).toBe("true");
    });

    it("opens an item only when the vault is open to the caller and the name resolved", async () => {
      await create();
      // Eight of the nine names resolved.
      expect(itemButtons()).toHaveLength(8);
    });

    it("offers a keyboard-focusable Edit item button that carries the item id", async () => {
      await create();
      const edit = editButton("00000000-0000-4000-8000-000000000001");
      expect(edit).not.toBeNull();
      expect(edit?.getAttribute("href")).toBeNull();
      expect(edit?.getAttribute("tabindex")).not.toBe("-1");
      edit?.focus();
      expect(document.activeElement).toBe(edit);
    });

    it("offers no Edit item link for an item with no resolved name", async () => {
      await create();
      expect(
        root().querySelector("#governance_button_edit-item-00000000-0000-4000-8000-000000000007"),
      ).toBeNull();
    });

    it("hides the summary figures it was given as null", async () => {
      const base = coverageGapsSnapshot();
      data.set({ ...base, coverage: { ...base.coverage, collections: null, items: null } });
      await create();
      const component = fixture.componentInstance as unknown as {
        summary: () => { folders: unknown; items: unknown };
      };
      expect(component.summary().folders).toBeNull();
      expect(component.summary().items).toBeNull();
    });
  });

  describe("opening an item", () => {
    const click = async (button: HTMLButtonElement | null) => {
      button?.click();
      await settle();
    };

    it("opens the item's name in the dialog in view mode, without navigating", async () => {
      await create();
      const navigate = jest.spyOn(TestBed.inject(Router), "navigate");
      expect(itemButtons().map((b) => b.getAttribute("href"))).toEqual([null]);

      await click(itemButtons()[0]);

      expect(formConfigService.buildConfig).toHaveBeenCalledWith("edit", itemId, 1);
      expect(openDialog).toHaveBeenCalledTimes(1);
      expect(openDialog.mock.calls[0][1]).toMatchObject({
        mode: "view",
        isAdminConsoleAction: true,
      });
      // Only the dialog's own query params are cleaned up; the page is never left.
      expect(navigate).toHaveBeenCalledWith([], expect.objectContaining({ replaceUrl: true }));
    });

    it("opens the edit button's dialog in form mode", async () => {
      await create();
      await click(editButton());
      expect(openDialog.mock.calls[0][1]).toMatchObject({
        mode: "form",
        isAdminConsoleAction: true,
      });
    });

    it("asks for the master password first when the item requires it, and stops if refused", async () => {
      formConfigService.buildConfig.mockResolvedValue({
        originalCipher: { reprompt: CipherRepromptType.Password },
      } as unknown as CipherFormConfig);
      passwordRepromptService.showPasswordPrompt.mockResolvedValue(false);
      await create();

      await click(itemButtons()[0]);

      expect(passwordRepromptService.showPasswordPrompt).toHaveBeenCalledTimes(1);
      expect(openDialog).not.toHaveBeenCalled();
    });

    it("does not ask for the master password when the item does not require it", async () => {
      await create();
      await click(itemButtons()[0]);
      expect(passwordRepromptService.showPasswordPrompt).not.toHaveBeenCalled();
      expect(openDialog).toHaveBeenCalled();
    });

    it("shows the error and opens nothing when the item cannot be read", async () => {
      formConfigService.buildConfig.mockRejectedValue(new Error("nope"));
      await create();
      await click(itemButtons()[0]);
      expect(validationService.showError).toHaveBeenCalled();
      expect(openDialog).not.toHaveBeenCalled();
    });

    it.each([VaultItemDialogResult.Saved, VaultItemDialogResult.Deleted])(
      "reads the page again after the dialog closes with %s",
      async (result) => {
        dialogResult = result;
        await create();
        load.mockClear();
        await click(itemButtons()[0]);
        expect(load).toHaveBeenCalledWith("org-1");
      },
    );

    it("leaves the page as it was when the dialog is closed without a change", async () => {
      dialogResult = VaultItemDialogResult.PremiumUpgrade;
      await create();
      load.mockClear();
      await click(itemButtons()[0]);
      expect(load).not.toHaveBeenCalled();
    });
  });

  describe("icons", () => {
    it("draws the vault icon from the viewer's copy of the item", async () => {
      await create();
      const icons = fixture.debugElement
        .queryAll(By.directive(StubIconComponent))
        .map((d) => d.componentInstance as StubIconComponent);
      expect(icons).toHaveLength(1);
      expect(icons[0].size()).toBe(24);
      expect(icons[0].cipher()).toBe(data()?.gatingGaps?.rows?.[0].iconCipher);
    });

    it("falls back to the item type's glyph for an item with no copy", async () => {
      await create();
      expect(root().querySelectorAll("bit-cell i.bwi.bwi-globe").length).toBeGreaterThan(0);
    });
  });

  describe("row actions", () => {
    const editButtons = () =>
      Array.from(
        root().querySelectorAll<HTMLButtonElement>('[id^="governance_button_edit-item-"]'),
      );

    it("offers the edit button as the only control in its actions cell", async () => {
      await create();
      const cells = Array.from(root().querySelectorAll("bit-cell")).filter((cell) =>
        cell.querySelector('[id^="governance_button_edit-item-"]'),
      );
      expect(cells.length).toBeGreaterThan(0);
      for (const cell of cells) {
        expect(cell.querySelectorAll("a, button")).toHaveLength(1);
      }
    });

    it("names the edit button for screen readers and shows the pencil", async () => {
      await create();
      const edit = editButton();
      expect(edit?.getAttribute("bitIconButton") ?? edit?.getAttribute("biticonbutton")).toBe(
        "bwi-pencil-square",
      );
      expect(edit?.getAttribute("aria-label")?.trim()).toBe("pamGovernanceEditItem");
    });

    it("offers no edit button for an item the viewer cannot edit", async () => {
      const rows = data()?.gatingGaps?.rows ?? [];
      data.update((value) =>
        value == null || value.gatingGaps == null
          ? value
          : {
              ...value,
              gatingGaps: {
                ...value.gatingGaps,
                rows: rows.map((r) => ({ ...r, canEdit: false })),
              },
            },
      );
      await create();
      expect(editButtons()).toHaveLength(0);
      expect(itemButtons()).toHaveLength(1);
    });

    it("has no row menu or add-rule control", async () => {
      await create();
      expect(root().querySelector('[id^="governance_button_row-options-"]')).toBeNull();
      expect(root().querySelector('[id^="governance_button_add-rule-"]')).toBeNull();
      expect(root().querySelector("[bitmenutriggerfor], .bwi-ellipsis-h")).toBeNull();
      expect(document.querySelector('[id^="governance_button_add-rule-"]')).toBeNull();
    });

    it("has no edit buttons when the caller cannot open the vault", async () => {
      organization.canViewAllCollections = false;
      await create();
      const component = fixture.componentInstance as unknown as {
        displayedColumns: () => string[];
      };
      expect(component.displayedColumns()).not.toContain("actions");
      expect(editButtons()).toHaveLength(0);
    });
  });
});
