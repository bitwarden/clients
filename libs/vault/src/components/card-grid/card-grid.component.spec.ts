import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";

import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CollectionId, OrganizationId } from "@bitwarden/common/types/guid";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";

import { VaultScope, VaultScopeType } from "../../models/vault-scope";

import { CardGridComponent } from "./card-grid.component";

/**
 * Nine cards — three columns × three rows — render before the rest collapse. jsdom lays nothing out,
 * so a grid no suite has sized reports no width and falls back to its widest layout; the suites that
 * exercise narrower grids drive {@link resizeGridTo} instead.
 */
const COLLAPSED_CARD_COUNT = 9;

/** Widths that fit each column count, and the three rows of cards the grid shows at it. */
const WIDTHS = [
  { width: 300, columns: 1, collapsedCards: 3 },
  { width: 600, columns: 2, collapsedCards: 6 },
  { width: 1200, columns: 3, collapsedCards: 9 },
];

const TRIGGER_SELECTOR = "#card-grid_button_toggle-overflow";

const organizationId = "org-1" as OrganizationId;

/** The folder the scope drills into by default, and the one most suites hang children off. */
const PARENT = { id: "engineering" as CollectionId, name: "Engineering" };

describe("CardGridComponent", () => {
  let fixture: ComponentFixture<CardGridComponent>;

  /**
   * The observers the component has attached to its grid, and what each is watching. jsdom has no
   * layout of its own, so widths reach the component through these rather than off the element.
   */
  let observers: { callback: ResizeObserverCallback; targets: Element[] }[];
  const realResizeObserver = global.ResizeObserver;

  /** Lays the grid out at `width` px, as a browser resized to fit it would report. */
  function resizeGridTo(width: number) {
    observers.forEach(({ callback, targets }) => {
      const entries = targets.map(
        (target) =>
          ({
            target,
            contentBoxSize: [{ inlineSize: width, blockSize: 0 }],
          }) as unknown as ResizeObserverEntry,
      );
      callback(entries, {} as ResizeObserver);
    });
    fixture.detectChanges();
  }

  /** The organization vault, drilled into a shared folder — the only scope that holds one. */
  const scopeTo = (collectionId?: CollectionId): VaultScope => ({
    type: VaultScopeType.Organization,
    organizationId,
    collectionId,
  });

  function collection(id: string, name: string): CollectionView {
    return new CollectionView({ id: id as CollectionId, organizationId, name });
  }

  /**
   * A folder and `count` children beneath it, flat and nested by name — the shape the collection
   * services hold, which the grid resolves into a tree of its own.
   */
  function folderTree(
    parent: { id: CollectionId; name: string } = PARENT,
    count = 0,
  ): CollectionView[] {
    return [
      collection(parent.id, parent.name),
      ...Array.from({ length: count }, (_, i) =>
        collection(`${parent.id}-folder-${i}`, `${parent.name}/Folder ${i}`),
      ),
    ];
  }

  /** {@link folderTree} for the default parent, which the default scope drills into. */
  function children(count: number): CollectionView[] {
    return folderTree(PARENT, count);
  }

  /** One of the user's own folders, flat and nested by name like the folder services hold them. */
  function folder(id: string, name: string): FolderView {
    return Object.assign(new FolderView(), { id, name });
  }

  /** The scope of a My folder's page. */
  const folderScope = (folderId: string): VaultScope => ({
    type: VaultScopeType.Folder,
    folderId,
  });

  function createFolderComponent(
    folders: FolderView[],
    scope: VaultScope = folderScope("banking"),
  ) {
    fixture = TestBed.createComponent(CardGridComponent);
    fixture.componentRef.setInput("folders", folders);
    fixture.componentRef.setInput("scope", scope);
    fixture.detectChanges();
  }

  function createComponent(
    collections: CollectionView[],
    scope: VaultScope = scopeTo(PARENT.id),
    startingState: { open?: boolean; initiallyExpanded?: boolean } = {},
  ) {
    fixture = TestBed.createComponent(CardGridComponent);
    fixture.componentRef.setInput("collections", collections);
    fixture.componentRef.setInput("scope", scope);
    Object.entries(startingState).forEach(([input, value]) =>
      fixture.componentRef.setInput(input, value),
    );
    fixture.detectChanges();
  }

  /** The count is projected into the accordion trigger's `end` slot, alongside the title. */
  function countLabel(): string | undefined {
    return fixture.nativeElement.querySelector('[slot="end"]')?.textContent?.trim();
  }

  /** `bit-accordion` renders its `title` input as the first span in its trigger. */
  function accordionTitle(): string | undefined {
    return fixture.nativeElement
      .querySelector('[data-accordion-trigger] span:not([slot="end"])')
      ?.textContent?.trim();
  }

  function accordionOpen(): string | null | undefined {
    return fixture.nativeElement
      .querySelector("[data-accordion-trigger]")
      ?.getAttribute("aria-expanded");
  }

  /** The cards themselves, distinguished from the overflow trigger by their `bit-item-content`. */
  function cards(): HTMLAnchorElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll("a[bit-item-content]"));
  }

  /** A card's folder name, without the item count in its trailing slot. */
  function cardName(card: Element | null): string | undefined {
    const clone = card?.cloneNode(true) as HTMLElement | undefined;
    clone?.querySelectorAll('[slot="end"]').forEach((end) => end.remove());
    return clone?.textContent?.trim();
  }

  function trigger(): HTMLButtonElement | null {
    return fixture.nativeElement.querySelector(TRIGGER_SELECTOR);
  }

  /** Uses the trigger, then settles the focus move it schedules for after the cards render. */
  async function clickTrigger() {
    trigger()?.click();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    observers = [];
    global.ResizeObserver = class implements ResizeObserver {
      private readonly observed: { callback: ResizeObserverCallback; targets: Element[] };

      constructor(callback: ResizeObserverCallback) {
        this.observed = { callback, targets: [] };
        observers.push(this.observed);
      }

      observe(target: Element) {
        this.observed.targets.push(target);
      }

      unobserve(target: Element) {
        this.observed.targets = this.observed.targets.filter((observed) => observed !== target);
      }

      disconnect() {
        this.observed.targets = [];
      }
    };

    await TestBed.configureTestingModule({
      imports: [CardGridComponent],
      providers: [
        provideRouter([]),
        {
          provide: I18nService,
          useValue: {
            // `I18nPipe` always forwards three positional params, so drop the unfilled ones.
            t: (key: string, ...params: (string | number | undefined)[]) => {
              const provided = params.filter((param) => param !== undefined);
              return provided.length > 0 ? `${key}:${provided.join(",")}` : key;
            },
          },
        },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    global.ResizeObserver = realResizeObserver;
  });

  describe("rendering child folders", () => {
    it("renders each child as a card with a folder icon, name, and trailing chevron", () => {
      createComponent(children(2));

      expect(cards()).toHaveLength(2);
      expect(cards().map(cardName)).toEqual(["Folder 0", "Folder 1"]);

      cards().forEach((card) => {
        expect(card.querySelector("bit-icon-tile bit-icon")?.classList).toContain(
          "bwi-shared-folder",
        );
        expect(card.querySelector(".bwi-angle-right")).not.toBeNull();
      });
    });

    // This test needs the updates to bit-items in CL-982
    // it("borders each card on all four sides rather than as a stacked list row", () => {
    //   createComponent(children(2));

    //   // Each card stands alone rather than sitting in a stacked list, so it carries `bit-item`'s own
    //   // border on all four sides — no grid-local override.
    //   fixture.nativeElement.querySelectorAll("bit-item").forEach((item: HTMLElement) => {
    //     expect(item.classList).toContain("tw-border");
    //     expect(item.classList).toContain("tw-border-border-base");
    //   });
    // });

    it("renders nothing when the folder in view has no children", () => {
      createComponent(children(0));

      expect(fixture.nativeElement.querySelector("bit-accordion")).toBeNull();
      expect(cards()).toHaveLength(0);
    });

    it("shows only the direct children of the folder in view", () => {
      const grandchild = collection("platform", `${PARENT.name}/Folder 0/Platform`);
      createComponent([...children(2), grandchild]);

      // A grandchild arrives with the drill-in to its own parent, not before.
      expect(cards().map((card) => card.id)).toEqual([
        `card-grid_link_folder-${PARENT.id}-folder-0`,
        `card-grid_link_folder-${PARENT.id}-folder-1`,
      ]);
    });

    it("counts the folders nested directly inside each card beneath its name", () => {
      createComponent([
        ...children(3),
        collection("backend", `${PARENT.name}/Folder 0/Backend`),
        collection("frontend", `${PARENT.name}/Folder 0/Frontend`),
        collection("api", `${PARENT.name}/Folder 0/Backend/API`),
        collection("payroll", `${PARENT.name}/Folder 1/Payroll`),
      ]);

      expect(
        cards().map((card) => card.querySelector('[slot="secondary"]')?.textContent?.trim()),
      ).toEqual(["nestedSharedFolderCount:2", "nestedSharedFolderSingular", undefined]);
    });

    it("counts the items in and beneath each card in its trailing slot", () => {
      const inFolder = (id: string, collectionId: string) =>
        Object.assign(new CipherView(), {
          id,
          organizationId,
          collectionIds: [collectionId as CollectionId],
        });
      fixture = TestBed.createComponent(CardGridComponent);
      fixture.componentRef.setInput("collections", [
        ...children(3),
        collection("backend", `${PARENT.name}/Folder 0/Backend`),
      ]);
      fixture.componentRef.setInput("ciphers", [
        inFolder("1", `${PARENT.id}-folder-0`),
        inFolder("2", "backend"),
        inFolder("3", `${PARENT.id}-folder-1`),
      ]);
      fixture.componentRef.setInput("scope", scopeTo(PARENT.id));
      fixture.detectChanges();

      expect(
        cards().map((card) => card.querySelector('span[slot="end"]')?.textContent?.trim()),
      ).toEqual(["itemCount:2", "itemSingular", "itemCount:0"]);
    });

    it("names a child whose intermediate parent is missing by its path below the folder in view", () => {
      createComponent([
        collection(PARENT.id, PARENT.name),
        collection("deepest", `${PARENT.name}/Next/Deeper/Deepest`),
      ]);

      expect(cards().map(cardName)).toEqual(["Next/Deeper/Deepest"]);
    });

    it("caps the grid at three columns, each at least 240px wide, with 12px spacing", () => {
      createComponent(children(3));

      const grid: HTMLElement = fixture.nativeElement.querySelector("ul");
      expect(grid.classList).toContain("tw-gap-3");
      expect(grid.style.gridTemplateColumns).toBe(
        "repeat(auto-fill, minmax(min(100%, max(240px, (100% - 1.5rem) / 3)), 1fr))",
      );
    });
  });

  describe("the folder the scope names", () => {
    // Nesting is carried in the name, so the tree is derived rather than declared.
    const departments = collection("departments", "Departments");
    const engineering = collection(PARENT.id, "Departments/Engineering");
    const platform = collection("platform", "Departments/Engineering/Platform");
    const nested = [departments, engineering, platform];

    it("titles the section by the folder's own name rather than its full path", () => {
      createComponent(nested);

      expect(accordionTitle()).toBe("sharedFoldersInParent:Engineering");
      expect(cards().map(cardName)).toEqual(["Platform"]);
    });

    it("renders nothing until the scope drills into a folder", () => {
      createComponent(nested, scopeTo());

      expect(fixture.nativeElement.querySelector("bit-accordion")).toBeNull();
    });

    // The scope of a personal vault, Trash, or the Archive holds no folder at all — only an
    // organization vault can be drilled into.
    it("renders nothing for a scope that can hold no folder", () => {
      createComponent(nested, { type: VaultScopeType.MyVault });

      expect(fixture.nativeElement.querySelector("bit-accordion")).toBeNull();
    });

    it("renders nothing for a folder the collections it is given do not hold", () => {
      createComponent(nested, scopeTo("another-vaults-folder" as CollectionId));

      expect(fixture.nativeElement.querySelector("bit-accordion")).toBeNull();
    });
  });

  describe("card links", () => {
    it("links each child to itself within the vault in view", () => {
      createComponent(children(2));

      expect(cards().map((card) => card.getAttribute("href"))).toEqual([
        "/vault/org-1/shared-folders/engineering-folder-0",
        "/vault/org-1/shared-folders/engineering-folder-1",
      ]);
    });

    it("replaces the folder segment rather than nesting under it", () => {
      const engineering = collection(PARENT.id, "Departments/Engineering");
      const platform = collection("platform", "Departments/Engineering/Platform");
      createComponent([collection("departments", "Departments"), engineering, platform]);

      expect(cards()[0].getAttribute("href")).toBe("/vault/org-1/shared-folders/platform");
    });

    // Cmd/ctrl-click, middle-click, and Enter all have to open the folder, which only a real anchor
    // with an href gives for free.
    it("renders cards as anchors rather than buttons", () => {
      createComponent(children(1));

      const card = cards()[0];
      expect(card.tagName).toBe("A");
      expect(card.getAttribute("href")).not.toBeNull();
      expect(fixture.nativeElement.querySelector("button[bit-item-content]")).toBeNull();
    });

    it("gives each card an id naming the folder it opens", () => {
      createComponent(children(1));

      expect(cards()[0].id).toBe("card-grid_link_folder-engineering-folder-0");
    });
  });

  // The grid keeps three rows on show whatever it is wide enough to fit in one, so the cutoff moves
  // with the window instead of leaving nine cards to spill over five rows at two columns.
  describe("the three rows on show", () => {
    it.each(WIDTHS)(
      "shows three rows — $collapsedCards cards — at $columns column(s)",
      ({ width, collapsedCards }) => {
        createComponent(children(COLLAPSED_CARD_COUNT + 3));

        resizeGridTo(width);

        expect(cards()).toHaveLength(collapsedCards);
        expect(trigger()).not.toBeNull();
      },
    );

    it("drops rows of cards as the window narrows, and restores them as it widens", () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 3));

      resizeGridTo(1200);
      expect(cards()).toHaveLength(9);

      resizeGridTo(600);
      expect(cards()).toHaveLength(6);

      resizeGridTo(300);
      expect(cards()).toHaveLength(3);

      resizeGridTo(1200);
      expect(cards()).toHaveLength(9);
    });

    it("keeps every card on show while expanded, however narrow the window", () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 3), scopeTo(PARENT.id), {
        initiallyExpanded: true,
      });

      resizeGridTo(300);

      expect(cards()).toHaveLength(COLLAPSED_CARD_COUNT + 3);
    });

    it("hides the trigger once the window is wide enough for three rows to hold every child", () => {
      createComponent(children(7));

      resizeGridTo(600);
      expect(cards()).toHaveLength(6);
      expect(trigger()).not.toBeNull();

      resizeGridTo(1200);
      expect(cards()).toHaveLength(7);
      expect(trigger()).toBeNull();
    });

    it("focuses the card the current width had left behind", async () => {
      createComponent(children(8));

      resizeGridTo(600);
      await clickTrigger();

      // The seventh card, first past the six the two-column grid shows, rather than the tenth a
      // three-column grid would have cut off at.
      expect(document.activeElement).toBe(cards()[6]);
      expect(cardName(document.activeElement)).toBe("Folder 6");
    });
  });

  describe("overflow rows", () => {
    it("renders no trigger when the children fit in the first three rows", () => {
      createComponent(children(COLLAPSED_CARD_COUNT));

      expect(cards()).toHaveLength(COLLAPSED_CARD_COUNT);
      expect(trigger()).toBeNull();
    });

    it("withholds the overflow cards until the trigger is used", () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 3));

      expect(cards()).toHaveLength(COLLAPSED_CARD_COUNT);
      expect(trigger()?.textContent?.trim()).toBe("showAll");

      trigger()?.click();
      fixture.detectChanges();

      expect(cards()).toHaveLength(COLLAPSED_CARD_COUNT + 3);
      expect(trigger()?.textContent?.trim()).toBe("showLess");
    });

    it("appends the overflow cards to the same grid so they fill the last partial row", () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 3));

      trigger()?.click();
      fixture.detectChanges();

      // A second grid below the first would restart at its own first column, leaving any empty slot
      // in the last row of the collapsed grid permanently blank.
      const grids = fixture.nativeElement.querySelectorAll("ul");
      expect(grids).toHaveLength(1);
      expect(grids[0].querySelectorAll("a[bit-item-content]")).toHaveLength(
        COLLAPSED_CARD_COUNT + 3,
      );
    });

    it("reflects the open state on the trigger's aria-expanded", () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 1));

      expect(trigger()?.getAttribute("aria-expanded")).toBe("false");

      trigger()?.click();
      fixture.detectChanges();

      expect(trigger()?.getAttribute("aria-expanded")).toBe("true");
    });

    it("points the trigger at the grid it reveals cards into", () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 1));

      const gridId = fixture.nativeElement.querySelector("ul").id;
      expect(gridId).not.toBe("");
      expect(trigger()?.getAttribute("aria-controls")).toBe(gridId);
    });

    it("flips the trigger's caret to match the open state", () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 1));

      expect(trigger()?.querySelector("i")?.classList).toContain("bwi-angle-down");

      trigger()?.click();
      fixture.detectChanges();

      expect(trigger()?.querySelector("i")?.classList).toContain("bwi-angle-up");
    });

    it("reveals the overflow from the first render when the host asks for it", () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 3), scopeTo(PARENT.id), {
        initiallyExpanded: true,
      });

      expect(cards()).toHaveLength(COLLAPSED_CARD_COUNT + 3);
      expect(trigger()?.getAttribute("aria-expanded")).toBe("true");
    });

    it("re-collapses when the scope moves to a folder with different children", () => {
      const design = { id: "design" as CollectionId, name: "Design" };
      createComponent([
        ...children(COLLAPSED_CARD_COUNT + 1),
        ...folderTree(design, COLLAPSED_CARD_COUNT + 2),
      ]);

      trigger()?.click();
      fixture.detectChanges();
      expect(trigger()?.getAttribute("aria-expanded")).toBe("true");

      fixture.componentRef.setInput("scope", scopeTo(design.id));
      fixture.detectChanges();

      expect(trigger()?.getAttribute("aria-expanded")).toBe("false");
    });
  });

  // Why the expand moves focus: see CardGridComponent.toggleExpanded.
  describe("focus on expansion", () => {
    it("moves focus to the first card the trigger reveals", async () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 4));

      await clickTrigger();

      expect(cards()).toHaveLength(COLLAPSED_CARD_COUNT + 4);
      expect(document.activeElement).toBe(cards()[COLLAPSED_CARD_COUNT]);
    });

    it("moves focus to the lone card a single revealed row holds", async () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 1));

      await clickTrigger();

      expect(document.activeElement).toBe(cards()[COLLAPSED_CARD_COUNT]);
    });

    it("leaves focus alone on the initial collapsed render", async () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 4));
      await fixture.whenStable();

      expect(cards()).not.toContain(document.activeElement);
    });

    // Nothing was revealed, so there is nothing to move focus to.
    it("leaves focus alone when the host renders the grid expanded", async () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 4), scopeTo(PARENT.id), {
        initiallyExpanded: true,
      });
      await fixture.whenStable();

      expect(cards()).not.toContain(document.activeElement);
    });

    // The browser leaves focus on the trigger: collapsing reveals nothing to move it to.
    it("keeps focus on the trigger when it collapses the grid again", async () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 4));

      await clickTrigger();
      trigger()?.focus();

      await clickTrigger();

      expect(document.activeElement).toBe(trigger());
    });
  });

  describe("header", () => {
    it("titles the section with the name of the folder in view", () => {
      createComponent(children(2));

      expect(accordionTitle()).toBe("sharedFoldersInParent:Engineering");
    });

    it("shows the child count alongside the title", () => {
      createComponent(children(16));

      expect(countLabel()).toBe("sharedFolderCount:16");
    });

    it("uses the singular sentence for a lone child", () => {
      createComponent(children(1));

      expect(countLabel()).toBe("sharedFolderSingular:1");
    });

    it("emphasizes the number without splitting the translated sentence", () => {
      createComponent(children(16));

      // The sentinel is substituted into the whole translated sentence, which is then split around
      // it, so the count is bold while the surrounding words keep their translated order.
      const emphasized = fixture.nativeElement.querySelector('[slot="end"] strong');
      expect(emphasized.textContent).toBe("16");
      expect(emphasized.classList).toContain("tw-font-bold");
      expect(countLabel()).toBe("sharedFolderCount:16");
      expect(countLabel()).not.toContain("\uFFFC");
    });

    it("counts every child, not just the rows on show", () => {
      createComponent(children(COLLAPSED_CARD_COUNT + 7));

      expect(cards()).toHaveLength(COLLAPSED_CARD_COUNT);
      expect(countLabel()).toBe(`sharedFolderCount:${COLLAPSED_CARD_COUNT + 7}`);
    });

    it("opens the section by default", () => {
      createComponent(children(2));

      expect(accordionOpen()).toBe("true");
    });

    it("starts the section closed when the host asks for it", () => {
      createComponent(children(2), scopeTo(PARENT.id), { open: false });

      expect(accordionOpen()).toBe("false");
      // The header still carries the folder's name and child count while the cards are hidden.
      expect(accordionTitle()).toBe("sharedFoldersInParent:Engineering");
      expect(countLabel()).toBe("sharedFolderCount:2");
    });

    it("names the region holding the cards with the titled accordion trigger", () => {
      createComponent(children(1));

      const region = fixture.nativeElement.querySelector("[data-accordion-content]");
      const accordionTrigger = fixture.nativeElement.querySelector("[data-accordion-trigger]");

      expect(region.getAttribute("aria-labelledby")).toBe(accordionTrigger.id);
      expect(region.querySelector("a[bit-item-content]")).not.toBeNull();
    });
  });

  describe("my folders", () => {
    const banking = folder("banking", "Banking");

    it("renders the folder's direct children as folder cards", () => {
      createFolderComponent([
        banking,
        folder("checking", "Banking/Checking"),
        folder("savings", "Banking/Savings"),
        folder("other", "Other"),
      ]);

      expect(cards().map(cardName)).toEqual(["Checking", "Savings"]);
      cards().forEach((card) => {
        expect(card.querySelector("bit-icon-tile bit-icon")?.classList).toContain("bwi-folder");
        expect(card.querySelector("bit-icon-tile bit-icon")?.classList).not.toContain(
          "bwi-shared-folder",
        );
      });
    });

    it("titles and counts the section with the folder messages", () => {
      createFolderComponent([
        banking,
        folder("checking", "Banking/Checking"),
        folder("savings", "Banking/Savings"),
      ]);

      expect(accordionTitle()).toBe("foldersInParent:Banking");
      expect(countLabel()).toBe("folderCount:2");
    });

    it("uses the singular count for a single child", () => {
      createFolderComponent([banking, folder("checking", "Banking/Checking")]);

      expect(countLabel()).toBe("folderSingular:1");
    });

    it("counts the folders nested directly inside each card beneath its name", () => {
      createFolderComponent([
        banking,
        folder("checking", "Banking/Checking"),
        folder("savings", "Banking/Savings"),
        folder("joint", "Banking/Checking/Joint"),
        folder("solo", "Banking/Checking/Solo"),
        folder("cards", "Banking/Savings/Cards"),
        folder("misc", "Banking/Misc"),
      ]);

      expect(
        cards().map((card) => card.querySelector('[slot="secondary"]')?.textContent?.trim()),
      ).toEqual(["nestedFolderCount:2", undefined, "nestedFolderSingular"]);
    });

    it("links each card to its folder's page", () => {
      createFolderComponent([banking, folder("checking", "Banking/Checking")]);

      expect(cards()[0].getAttribute("href")).toBe("/folders/checking");
      expect(cards()[0].id).toBe("card-grid_link_folder-checking");
    });

    it("renders nothing when the folder has no children", () => {
      createFolderComponent([banking, folder("other", "Other")]);

      expect(fixture.nativeElement.querySelector("bit-accordion")).toBeNull();
    });

    it("renders nothing for a folder the folders it is given do not hold", () => {
      createFolderComponent([banking], folderScope("unknown"));

      expect(fixture.nativeElement.querySelector("bit-accordion")).toBeNull();
    });
  });
});
