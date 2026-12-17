import { ChangeDetectionStrategy, Component, NO_ERRORS_SCHEMA, input, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";

import { IconComponent } from "@bitwarden/angular/vault/components/icon.component";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { BitTableV2Component, DialogService } from "@bitwarden/components";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";

import {
  coverageGapsSnapshot,
  gatingGapsUnavailableSnapshot,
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
  let fixture: ComponentFixture<GovernanceBypassingItemsReportComponent>;
  let data: ReturnType<typeof signal<GovernanceSnapshot | null>>;
  let detailLoading: ReturnType<typeof signal<boolean>>;
  let organization: ReturnType<typeof allowedOrganization>;
  let load: jest.Mock;

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [GovernanceBypassingItemsReportComponent],
      providers: [].concat(
        governancePageProviders({
          snapshot: data,
          organization,
          detailLoading,
          load,
        }) as never,
      ),
    })
      .overrideComponent(GovernanceBypassingItemsReportComponent, {
        remove: { imports: [HeaderModule, IconComponent] },
        add: { imports: [StubIconComponent], schemas: [NO_ERRORS_SCHEMA] },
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
    data = signal<GovernanceSnapshot | null>(snapshot());
    detailLoading = signal(false);
    organization = allowedOrganization();
    load = jest.fn().mockResolvedValue(undefined);
  });

  const root = () => fixture.nativeElement as HTMLElement;
  const text = () => (root().textContent ?? "").replace(/\s+/g, " ");
  const table = () =>
    fixture.debugElement.query(By.directive(BitTableV2Component))
      ?.componentInstance as BitTableV2Component<GatingGapRow, never>;
  const hrefs = () => Array.from(root().querySelectorAll("a")).map((a) => a.getAttribute("href"));

  it("loads the list of items when it opens", async () => {
    await create();
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith("org-1");
  });

  it("puts a coverage gaps heading above the table and leaves the title to the header", async () => {
    await create();
    expect(text()).not.toContain("pamGovernanceAccessCoverage");
    const h2 = Array.from(root().querySelectorAll("h2")).map((h) => h.textContent?.trim());
    expect(h2).toContain("pamGovernanceCoverageGaps");
    expect(text()).toContain("pamGovernanceCoverageGapsDescriptionSharedFolder");
  });

  it("lists each item with where it is governed and where it is not, in a v2 table", async () => {
    await create();
    expect(table()).toBeDefined();
    expect(root().querySelector("bit-table")).toBeNull();
    expect(text()).toContain("Prod DB");
    expect(text()).toContain("Production");
    expect(text()).toContain("=Shared logins");
    expect(text()).toContain("pamGovernanceColumnGatedIn");
    expect(text()).toContain("pamGovernanceColumnUngatedIn");
  });

  it("labels a name the viewer cannot resolve with the first group of its id", async () => {
    await create();
    expect(text()).toContain("pamGovernanceUnknownItemRef 7a2e9a4b");
  });

  it("names the rule without a link when the caller cannot manage access rules", async () => {
    organization.canManageAccessRules = false;
    await create();
    expect(text()).toContain("Production access");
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

  const itemButtons = () =>
    Array.from(root().querySelectorAll<HTMLButtonElement>('[id^="governance_link_item-"]'));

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

  it("sets the loading flag on the table while the list is being read", async () => {
    data.set(snapshot({ gatingGaps: { count: 2, rows: null } }));
    detailLoading.set(true);
    await create();
    expect(table().loading()).toBe(true);
    expect(root().querySelector("bit-section")?.getAttribute("aria-busy")).toBe("true");
  });

  it("does not flag the table as loading once the list is read", async () => {
    await create();
    expect(table().loading()).toBe(false);
    expect(root().querySelector('[role="status"]')).toBeNull();
  });

  it("shows one empty state, and no table or explanation, when the list is hidden", async () => {
    data.set(snapshot({ gatingGaps: null }));
    await create();
    expect(text()).toContain("pamGovernanceScanFailedTitle");
    expect(table()).toBeUndefined();
    expect(text()).not.toMatch(/\d/);
  });

  it("shows the unavailable state when the rows are null and nothing is loading", async () => {
    data.set(gatingGapsUnavailableSnapshot());
    await create();
    expect(text()).toContain("pamGovernanceScanFailedTitle");
    expect(text()).toContain("pamGovernanceScanFailedDescription");
    expect(table()).toBeUndefined();
    // The export lives in the table's toolbar, so with no table there is nothing to export.
    expect(root().querySelector("#governance_button_export-bypassing-items")).toBeNull();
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
      expect(text()).toContain("pamGovernanceNoItemsMatchQuery zzz");
      root().querySelector<HTMLButtonElement>("#governance_button_clear-search")?.click();
      await settle();
      expect(itemsOnScreen()).toHaveLength(9);
      expect(text()).not.toContain("pamGovernanceNoItemsMatchQuery");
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
      expect(hrefs()).toContain("/organizations/org-1/pam/access-rules");
    });

    it("offers no access rules link in the all-caught-up state to a caller who cannot open it", async () => {
      organization.canManageAccessRules = false;
      data.set(snapshot({ gatingGaps: { count: 0, rows: [] } }));
      await create();
      expect(text()).toContain("pamGovernanceAllCaughtUpTitle");
      expect(root().querySelector("#governance_link_view-access-rules")).toBeNull();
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
});
