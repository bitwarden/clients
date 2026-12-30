import { ComponentFixture, TestBed } from "@angular/core/testing";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import {
  CoverageFolderChipsComponent,
  CoverageFolderKind,
} from "./coverage-folder-chips.component";
import { CoverageFolder } from "./coverage-gaps";

describe("CoverageFolderChipsComponent", () => {
  let fixture: ComponentFixture<CoverageFolderChipsComponent>;

  const create = async (folders: CoverageFolder[], kind: CoverageFolderKind = "accessible") => {
    await TestBed.configureTestingModule({
      imports: [CoverageFolderChipsComponent],
      providers: [
        {
          provide: I18nService,
          useValue: {
            t: (key: string, ...args: unknown[]) =>
              [key, ...args.filter((arg) => arg != null)].join(" "),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CoverageFolderChipsComponent);
    fixture.componentRef.setInput("folders", folders);
    fixture.componentRef.setInput("kind", kind);
    fixture.componentRef.setInput(
      "label",
      (folder: CoverageFolder) => folder.name ?? `Unknown (${folder.id})`,
    );
    fixture.componentRef.setInput("rowId", "c-1");
    fixture.detectChanges();
  };

  const root = () => fixture.nativeElement as HTMLElement;
  const chips = () =>
    Array.from(root().querySelectorAll<HTMLButtonElement>('[data-testid="coverage-folder-chip"]'));
  const more = () =>
    root().querySelector<HTMLButtonElement>('[data-testid="coverage-folder-more"]');

  it("shows a single folder as one chip, with no +N", async () => {
    await create([{ id: "f-1", name: "Engineering" }]);

    expect(chips().map((chip) => chip.textContent?.trim())).toEqual(["Engineering"]);
    expect(more()).toBeNull();
  });

  it("shows the first folder and +N for the rest", async () => {
    await create([
      { id: "f-1", name: "Engineering" },
      { id: "f-2", name: "Contractors" },
      { id: "f-3", name: null },
    ]);

    expect(chips().map((chip) => chip.textContent?.trim())).toEqual(["Engineering"]);
    expect(more()?.textContent?.trim()).toBe("+2");
    expect(more()?.getAttribute("aria-label")).toBe("pamCoverageShowMoreFolders 2");
    expect(more()?.id).toBe("coverage_button_more-accessible-c-1");
  });

  it("names each chip for the filter it applies", async () => {
    await create([{ id: "f-1", name: "Engineering" }]);

    expect(chips()[0].getAttribute("aria-label")).toBe("pamCoverageFilterByFolder Engineering");
  });

  it("uses the shared folder icon and subtle chip for accessible folders", async () => {
    await create([{ id: "f-1", name: "Engineering" }], "accessible");

    expect(root().querySelector(".bwi-shared-folder")).not.toBeNull();
    expect(chips()[0].className).toContain("tw-bg-bg-secondary");
  });

  it("uses the lock icon and purple chip for controlled folders", async () => {
    await create([{ id: "f-1", name: "Production" }], "controlled");

    expect(root().querySelector(".bwi-lock-encrypted")).not.toBeNull();
    expect(chips()[0].className).toContain("tw-bg-bg-accent-tertiary-soft");
  });

  it("colors the +N chip like the folder chips in its column", async () => {
    await create(
      [
        { id: "f-1", name: "Production" },
        { id: "f-2", name: "Release" },
      ],
      "controlled",
    );

    expect(more()?.className).toContain("tw-bg-bg-accent-tertiary-soft");
  });

  it("opens the rest in a popover with no heading, named for the column", async () => {
    await create(
      [
        { id: "f-1", name: "Engineering" },
        { id: "f-2", name: "Contractors" },
      ],
      "controlled",
    );

    more()?.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.getAttribute("aria-label")).toBe("pamCoverageColumnControlledIn");
    expect(dialog?.querySelector('[data-testid="bit-popover-title"]')).toBeNull();
    expect(dialog?.textContent).toContain("Contractors");
  });

  it("emits the folder when its chip is activated", async () => {
    await create([{ id: "f-1", name: "Engineering" }]);
    const selected: CoverageFolder[] = [];
    fixture.componentInstance.folderSelect.subscribe((folder) => selected.push(folder));

    chips()[0].click();

    expect(selected).toEqual([{ id: "f-1", name: "Engineering" }]);
  });

  it("shows an em dash, named for screen readers, when there are no folders", async () => {
    await create([]);

    expect(chips()).toHaveLength(0);
    expect(root().querySelector('[data-testid="coverage-folder-none"]')?.textContent).toBe("—");
    expect(root().textContent).toContain("none");
  });
});
