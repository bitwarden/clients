import { ChangeDetectionStrategy, Component, NO_ERRORS_SCHEMA, input } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { ActivatedRoute, provideRouter } from "@angular/router";
import { of } from "rxjs";

import { IconComponent } from "@bitwarden/angular/vault/components/icon.component";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { BitTableV2Component, DialogService, ToastService } from "@bitwarden/components";
import { RoutedVaultFilterService } from "@bitwarden/vault";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";
import { AdminConsoleCipherFormConfigService } from "@bitwarden/web-vault/app/vault/org-vault/services/admin-console-cipher-form-config.service";

import { CoverageGapRow } from "./coverage-gaps";
import { CoverageItemEditService } from "./coverage-item-edit.service";
import { CoveragePageComponent } from "./coverage-page.component";
import { CoverageService } from "./coverage.service";

@Component({
  selector: "app-vault-icon",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubIconComponent {
  readonly cipher = input.required<CipherViewLike>();
  readonly size = input<number>();
}

const row = (overrides: Partial<CoverageGapRow>): CoverageGapRow => ({
  cipherId: "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  cipherName: "Item",
  cipher: null,
  ungatedFolders: [],
  gatedFolders: [],
  canEdit: false,
  ...overrides,
});

const loginView = (name: string, username: string): CipherView => {
  const view = new CipherView();
  view.type = CipherType.Login;
  view.name = name;
  view.login = new LoginView();
  view.login.username = username;
  return view;
};

const ROWS: CoverageGapRow[] = [
  row({
    cipherId: "c-prod",
    cipherName: "Prod DB",
    cipher: loginView("Prod DB", "dba@prod"),
    ungatedFolders: [{ id: "f-shared", name: "Shared logins" }],
    gatedFolders: [{ id: "f-prod", name: "Production" }],
    canEdit: true,
  }),
  row({
    cipherId: "7a2e9a4b-5c3d-4e1f-a8b7-9c0d1e2f3a44",
    cipherName: null,
    ungatedFolders: [{ id: "0b6f8f0e-8d3c-4f5f-9c3e-6a3f2d9a1c11", name: null }],
    gatedFolders: [{ id: "f-prod", name: "Production" }],
  }),
  row({
    cipherId: "c-aws",
    cipherName: "AWS root",
    ungatedFolders: [
      { id: "f-ops", name: "Ops" },
      { id: "f-contractors", name: "Contractors" },
    ],
    gatedFolders: [{ id: "f-infra", name: "Infrastructure" }],
  }),
];

describe("CoveragePageComponent", () => {
  let fixture: ComponentFixture<CoveragePageComponent>;
  let loadGaps: jest.Mock;
  let hasAccessRules: jest.Mock;
  let edit: jest.Mock;
  let download: jest.Mock;
  let showToast: jest.Mock;

  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  };

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [CoveragePageComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { params: of({ organizationId: "org-1" }) } },
        { provide: CoverageService, useValue: { loadGaps, hasAccessRules } },
        { provide: FileDownloadService, useValue: { download } },
        { provide: ToastService, useValue: { showToast } },
        {
          provide: I18nService,
          useValue: {
            t: (key: string, ...args: unknown[]) =>
              [key, ...args.filter((arg) => arg != null)].join(" "),
          },
        },
      ],
    })
      .overrideComponent(CoveragePageComponent, {
        // Stub the web header, whose account menu and product switcher pull in half the app.
        remove: {
          imports: [HeaderModule, IconComponent],
          providers: [
            CoverageItemEditService,
            AdminConsoleCipherFormConfigService,
            RoutedVaultFilterService,
          ],
        },
        add: {
          imports: [StubIconComponent],
          schemas: [NO_ERRORS_SCHEMA],
          providers: [{ provide: CoverageItemEditService, useValue: { edit } }],
        },
      })
      .compileComponents();
    // Overridden rather than provided, since the table toolbar injects its own `DialogService`.
    TestBed.overrideProvider(DialogService, { useValue: { openSimpleDialog: jest.fn() } });
    fixture = TestBed.createComponent(CoveragePageComponent);
    await settle();
  };

  beforeEach(() => {
    loadGaps = jest.fn().mockResolvedValue(ROWS);
    hasAccessRules = jest.fn().mockResolvedValue(true);
    edit = jest.fn().mockResolvedValue(undefined);
    download = jest.fn();
    showToast = jest.fn();
  });

  const root = () => fixture.nativeElement as HTMLElement;
  const text = () => (root().textContent ?? "").replace(/\s+/g, " ");
  const query = (testId: string) => root().querySelector(`[data-testid="${testId}"]`);
  const table = () =>
    fixture.debugElement.query(By.directive(BitTableV2Component))
      ?.componentInstance as BitTableV2Component<CoverageGapRow, never>;
  const itemNames = () =>
    Array.from(root().querySelectorAll('[data-testid="coverage-item-name"]')).map((cell) =>
      cell.textContent?.trim(),
    );
  const setFilter = async (key: string, value: unknown) => {
    table()
      .filterControls()
      .find((control) => control.key() === key)
      ?.setValue(value);
    await settle();
  };

  it("titles the page Overview, with its subtitle", async () => {
    await create();
    const header = fixture.debugElement.query(By.css("app-header"));

    expect(header.properties["title"]).toBe("pamCoverageOverview");
    expect(header.nativeElement.textContent.trim()).toBe("pamCoverageSubtitle");
  });

  it("reads the gaps for the route's organization once", async () => {
    await create();

    expect(loadGaps).toHaveBeenCalledTimes(1);
    expect(loadGaps).toHaveBeenCalledWith("org-1");
  });

  describe("while loading", () => {
    beforeEach(() => {
      loadGaps = jest.fn().mockReturnValue(new Promise(() => {}));
    });

    it("shows the table skeleton in a busy section, announced through a status message", async () => {
      await create();

      expect(root().querySelector("app-pam-coverage-table-skeleton")).not.toBeNull();
      expect(query("coverage-section")?.getAttribute("aria-busy")).toBe("true");
      expect(query("coverage-loading-status")?.getAttribute("role")).toBe("status");
      expect(table()).toBeUndefined();
    });
  });

  describe("once loaded", () => {
    it("lists the items alphabetically", async () => {
      await create();

      // Case-insensitive, so the echoed fallback key sorts between the two names.
      expect(itemNames()).toEqual(["AWS root", "pamCoverageUnknownItem 7a2e9a4b", "Prod DB"]);
    });

    it("shows the username under the item name", async () => {
      await create();
      const subtitles = Array.from(
        root().querySelectorAll('[data-testid="coverage-item-subtitle"]'),
      ).map((el) => el.textContent?.trim());

      expect(subtitles).toEqual(["dba@prod"]);
    });

    it("heads the table with the coverage gaps title and description", async () => {
      await create();

      expect(text()).toContain("pamCoverageGapsHeading");
      expect(text()).toContain("pamCoverageGapsDescription");
    });

    it("shows the first shared folder per column, and +N for the rest", async () => {
      await create();
      const column = (kind: string) =>
        Array.from(root().querySelectorAll(`app-pam-coverage-folder-chips[kind="${kind}"]`)).map(
          (cell) => ({
            first: cell.querySelector('[data-testid="coverage-folder-chip"]')?.textContent?.trim(),
            more: cell.querySelector('[data-testid="coverage-folder-more"]')?.textContent?.trim(),
          }),
        );

      expect(text()).toContain("pamCoverageColumnAccessibleIn");
      expect(text()).toContain("pamCoverageColumnControlledIn");
      expect(column("accessible")).toEqual([
        { first: "Ops", more: "+1" },
        { first: "pamCoverageUnknownSharedFolder 0b6f8f0e", more: undefined },
        { first: "Shared logins", more: undefined },
      ]);
      expect(column("controlled")).toEqual([
        { first: "Infrastructure", more: undefined },
        { first: "Production", more: undefined },
        { first: "Production", more: undefined },
      ]);
    });

    it("has no rules column", async () => {
      await create();

      expect(text()).not.toContain("Rule");
    });

    it("drops the busy state, and shows no last-updated time", async () => {
      await create();

      expect(query("coverage-section")?.getAttribute("aria-busy")).toBeNull();
      expect(query("coverage-loading-status")).toBeNull();
      expect(text()).not.toContain("LastUpdated");
    });

    it("offers every shared folder once in the filter, alphabetically", async () => {
      await create();
      const options = Array.from(root().querySelectorAll("bit-filter-option")).map((el) =>
        el.textContent?.trim(),
      );

      expect(options).toEqual([
        "Contractors",
        "Infrastructure",
        "Ops",
        "pamCoverageUnknownSharedFolder 0b6f8f0e",
        "Production",
        "Shared logins",
      ]);
    });
  });

  describe("search and filter", () => {
    it("narrows the rows by item or shared folder name", async () => {
      await create();

      await setFilter("search", "prod db");
      expect(itemNames()).toEqual(["Prod DB"]);

      await setFilter("search", "ops");
      expect(itemNames()).toEqual(["AWS root"]);
    });

    it("narrows the rows to the picked shared folders", async () => {
      await create();

      await setFilter("folders", ["f-prod"]);

      expect(itemNames()).toEqual(["pamCoverageUnknownItem 7a2e9a4b", "Prod DB"]);
    });

    it("narrows the rows to a shared folder when its chip is activated", async () => {
      await create();
      const sharedLogins = Array.from(
        root().querySelectorAll<HTMLButtonElement>('[data-testid="coverage-folder-chip"]'),
      ).find((chip) => chip.textContent?.trim() === "Shared logins");

      sharedLogins?.click();
      await settle();

      expect(itemNames()).toEqual(["Prod DB"]);
    });

    it("shows a no-results state for a search that matches nothing, which can clear it", async () => {
      await create();
      await setFilter("search", "zzz");

      expect(query("coverage-no-search")?.textContent).toContain("pamCoverageNoSearchResults zzz");

      root().querySelector<HTMLButtonElement>("#coverage_button_clear-search")?.click();
      await settle();
      expect(itemNames()).toHaveLength(3);
    });

    it("shows a no-results state for filters that match nothing, which can clear them", async () => {
      await create();
      await setFilter("folders", ["f-ops"]);
      await setFilter("search", "prod");

      expect(query("coverage-no-filter")?.textContent).toContain("pamCoverageNoFilterResults");

      root().querySelector<HTMLButtonElement>("#coverage_button_clear-filters")?.click();
      await settle();
      expect(itemNames()).toHaveLength(3);
    });
  });

  it("shows the no-gaps state when there are none", async () => {
    loadGaps = jest.fn().mockResolvedValue([]);
    await create();

    expect(query("coverage-no-gaps")?.textContent).toContain("pamCoverageNoGapsTitle");
    expect(query("coverage-no-rules")).toBeNull();
    expect(itemNames()).toHaveLength(0);
  });

  it("checks for access rules only when there are no gaps", async () => {
    await create();

    expect(hasAccessRules).not.toHaveBeenCalled();
  });

  describe("with no access rules", () => {
    beforeEach(() => {
      loadGaps = jest.fn().mockResolvedValue([]);
      hasAccessRules = jest.fn().mockResolvedValue(false);
    });

    it("says there are no rules yet, with a Create access rule button", async () => {
      await create();

      const lockup = query("coverage-no-rules");
      expect(hasAccessRules).toHaveBeenCalledWith("org-1");
      expect(lockup?.textContent).toContain("pamCoverageNoRulesTitle");
      expect(lockup?.textContent).toContain("pamCoverageNoRulesDescription");
      expect(query("coverage-create-rule")?.textContent).toContain("pamCoverageCreateAccessRule");
      expect(query("coverage-no-gaps")).toBeNull();
    });

    it("falls back to the no-gaps state when the rules cannot be read", async () => {
      hasAccessRules.mockRejectedValue(new Error("boom"));
      await create();

      expect(query("coverage-no-gaps")).not.toBeNull();
      expect(query("coverage-no-rules")).toBeNull();
    });
  });

  describe("when the read fails", () => {
    beforeEach(() => {
      loadGaps = jest.fn().mockRejectedValue(new Error("boom"));
    });

    it("shows the error state with no rows", async () => {
      await create();

      expect(query("coverage-error")?.textContent).toContain("pamCoverageLoadFailedTitle");
      expect(query("coverage-error")?.textContent).toContain("pamCoverageLoadFailedDescription");
      expect(itemNames()).toHaveLength(0);
    });

    it("reads again on Try again", async () => {
      await create();
      loadGaps.mockResolvedValue(ROWS);

      root().querySelector<HTMLButtonElement>("#coverage_button_try-again")?.click();
      await settle();

      expect(loadGaps).toHaveBeenCalledTimes(2);
      expect(itemNames()).toHaveLength(3);
      expect(query("coverage-error")).toBeNull();
    });
  });
  describe("edit action", () => {
    const editButtons = () =>
      Array.from(root().querySelectorAll<HTMLButtonElement>('[data-testid="coverage-edit"]'));
    const nameOf = (name: string) =>
      Array.from(root().querySelectorAll<HTMLElement>('[data-testid="coverage-item-name"]')).find(
        (el) => el.textContent?.trim() === name,
      );

    it("offers Edit, and a linked name, only on items the viewer can edit", async () => {
      await create();

      expect(editButtons()).toHaveLength(1);
      expect(editButtons()[0].id).toBe("coverage_button_edit-c-prod");
      expect(editButtons()[0].getAttribute("aria-label")).toBe("editItemWithName Prod DB");
      expect(nameOf("Prod DB")?.tagName).toBe("BUTTON");
      expect(nameOf("AWS root")?.tagName).toBe("SPAN");
    });

    /** The dialog saves once, reporting whether the item is still in a controlled folder. */
    const saveWith = (controlled: boolean) =>
      edit.mockImplementation(
        async (_cipher: unknown, _ids: string[], saved: (controlled: boolean) => void) =>
          saved(controlled),
      );

    it("opens the item from the Edit button or its name", async () => {
      await create();

      editButtons()[0].click();
      nameOf("Prod DB")?.click();
      await settle();

      expect(edit).toHaveBeenCalledTimes(2);
      expect(edit).toHaveBeenCalledWith(
        ROWS[0].cipher,
        ROWS[0].gatedFolders.map((folder) => folder.id),
        expect.any(Function),
      );
    });

    it("re-reads the gaps after a save, keeping the search on screen", async () => {
      saveWith(true);
      await create();
      await setFilter("search", "Shared logins");

      editButtons()[0].click();
      await settle();

      expect(loadGaps).toHaveBeenCalledTimes(2);
      expect(query("coverage-table")).not.toBeNull();
      expect(table().filterValues().search).toBe("Shared logins");
      expect(itemNames()).toEqual(["Prod DB"]);
    });

    it("neither re-reads nor toasts when the dialog closes without a save", async () => {
      await create();

      editButtons()[0].click();
      await settle();

      expect(loadGaps).toHaveBeenCalledTimes(1);
      expect(showToast).not.toHaveBeenCalled();
    });

    it("says the gap closed when the item drops off the list", async () => {
      saveWith(true);
      await create();
      loadGaps.mockResolvedValue(ROWS.slice(1));

      editButtons()[0].click();
      await settle();

      expect(itemNames()).not.toContain("Prod DB");
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith({
        variant: "success",
        title: "editedItem",
        message: "pamCoverageGapClosed Prod DB",
      });
    });

    it("warns the gap closed but left the item ungated when it left every controlled folder", async () => {
      saveWith(false);
      await create();
      loadGaps.mockResolvedValue(ROWS.slice(1));

      editButtons()[0].click();
      await settle();

      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith({
        variant: "warning",
        title: "editedItem",
        message: "pamCoverageGapClosedUngated Prod DB",
      });
    });

    it("says the gap is not closed when the item stays on the list", async () => {
      saveWith(true);
      await create();

      editButtons()[0].click();
      await settle();

      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith({
        variant: "info",
        title: "editedItem",
        message: "pamCoverageGapNotClosed Prod DB",
      });
    });

    it("says only that the item saved when the re-read fails", async () => {
      saveWith(true);
      await create();
      loadGaps.mockRejectedValue(new Error("boom"));

      editButtons()[0].click();
      await settle();

      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith({ variant: "success", message: "editedItem" });
    });
  });

  describe("export", () => {
    const exportButton = () => query("coverage-export") as HTMLButtonElement;

    it("reads Export CSV", async () => {
      await create();

      expect(exportButton().textContent?.trim()).toBe("pamCoverageExportCsv");
    });

    it("downloads the rows on screen, in the table's order, as CSV", async () => {
      await create();
      await setFilter("folders", ["f-prod"]);

      exportButton().click();
      await settle();

      expect(download).toHaveBeenCalledTimes(1);
      const [{ fileName, blobData, blobOptions }] = download.mock.calls[0];
      expect(fileName).toMatch(/pam_coverage_gaps.*\.csv$/);
      expect(blobOptions).toEqual({ type: "text/csv" });
      expect(blobData.split("\r\n")).toEqual([
        '"item","accessibleIn","controlledIn"',
        '"pamCoverageUnknownItem 7a2e9a4b","pamCoverageUnknownSharedFolder 0b6f8f0e","Production"',
        '"Prod DB","Shared logins","Production"',
      ]);
    });

    it("is disabled while no rows are on screen", async () => {
      await create();
      // `bitButton` disables through aria-disabled, so it stays focusable.
      expect(exportButton().getAttribute("aria-disabled")).not.toBe("true");

      await setFilter("search", "nothing matches this");

      expect(exportButton().getAttribute("aria-disabled")).toBe("true");
    });
  });
});
