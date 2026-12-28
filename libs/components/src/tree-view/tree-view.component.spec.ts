import { Directionality } from "@angular/cdk/bidi";
import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";

import { TreeViewComponent } from "./tree-view.component";
import { TreeViewNode } from "./tree-view.models";

const nodes = (): TreeViewNode[] => [
  {
    id: "work",
    label: "Work",
    count: 7,
    accessibleName: "Work, 7 items",
    children: [
      {
        id: "clients",
        label: "Clients",
        count: 3,
        children: [{ id: "acme", label: "Acme", count: 1000 }],
      },
      { id: "tools", label: "Tools" },
    ],
  },
  { id: "personal", label: "Personal", count: 0 },
  {
    id: "virtual",
    label: "Virtual",
    selectable: false,
    children: [{ id: "child", label: "Child" }],
  },
  { id: "off", label: "Disabled", disabled: true },
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TreeViewComponent],
  template: `
    <bit-tree-view
      [nodes]="nodes()"
      ariaLabel="Folders"
      [selectedId]="selectedId()"
      [navigation]="navigation()"
      [(expandedIds)]="expandedIds"
      [revealId]="revealId()"
      [filterable]="filterable()"
      [rail]="rail()"
      filterLabel="Filter folders"
      emptyText="No folders yet"
      noMatchText="No folders match"
      (nodeActivated)="activated.push($event.id)"
    >
      <button slot="empty" type="button">Add folder</button>
    </bit-tree-view>
  `,
})
class HostComponent {
  readonly nodes = signal<TreeViewNode[]>(nodes());
  readonly selectedId = signal<string | null>(null);
  readonly navigation = signal(false);
  readonly expandedIds = signal<readonly string[]>([]);
  readonly revealId = signal<string | null>(null);
  readonly filterable = signal(false);
  readonly rail = signal(false);
  readonly activated: string[] = [];
}

describe("TreeViewComponent", () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let el: HTMLElement;

  const rows = () => Array.from(el.querySelectorAll<HTMLElement>('[role="treeitem"]'));
  const ids = () => rows().map((r) => r.dataset.treeRowId);
  const row = (id: string) => rows().find((r) => r.dataset.treeRowId === id)!;
  const press = (id: string, key: string) => {
    row(id).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    fixture.detectChanges();
  };
  const focused = () => (document.activeElement as HTMLElement | null)?.dataset.treeRowId;
  const type = (value: string) => {
    const input = el.querySelector<HTMLInputElement>("input")!;
    input.value = value;
    input.dispatchEvent(new Event("input"));
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    el = fixture.nativeElement;
    document.body.appendChild(el);
    fixture.detectChanges();
  });

  afterEach(() => el.remove());

  it("renders a labelled tree, collapsed by default", () => {
    expect(el.querySelector('[role="tree"]')?.getAttribute("aria-label")).toBe("Folders");
    expect(ids()).toEqual(["work", "personal", "virtual", "off"]);
  });

  it("sets level, size, position and aria-expanded only on parents", () => {
    host.expandedIds.set(["work"]);
    fixture.detectChanges();

    expect(ids()).toEqual(["work", "clients", "tools", "personal", "virtual", "off"]);
    expect(row("clients").getAttribute("aria-level")).toBe("2");
    expect(row("tools").getAttribute("aria-setsize")).toBe("2");
    expect(row("tools").getAttribute("aria-posinset")).toBe("2");
    expect(row("work").getAttribute("aria-expanded")).toBe("true");
    expect(row("clients").getAttribute("aria-expanded")).toBe("false");
    expect(row("tools").hasAttribute("aria-expanded")).toBe(false);
  });

  it("uses aria-selected by default and aria-current in navigation mode", () => {
    host.selectedId.set("personal");
    fixture.detectChanges();
    expect(row("personal").getAttribute("aria-selected")).toBe("true");
    expect(row("personal").hasAttribute("aria-current")).toBe(false);

    host.navigation.set(true);
    fixture.detectChanges();
    expect(row("personal").getAttribute("aria-current")).toBe("page");
    expect(row("personal").hasAttribute("aria-selected")).toBe(false);
  });

  it("sets aria-label only when accessibleName is set", () => {
    expect(row("work").getAttribute("aria-label")).toBe("Work, 7 items");
    expect(row("personal").hasAttribute("aria-label")).toBe(false);
  });

  it("has exactly one tab stop, the selected row when visible", () => {
    expect(rows().filter((r) => r.tabIndex === 0)).toEqual([row("work")]);

    host.selectedId.set("personal");
    fixture.detectChanges();
    expect(rows().filter((r) => r.tabIndex === 0)).toEqual([row("personal")]);
  });

  it("toggles from the chevron, emits expandedIds and does not activate", () => {
    row("work").querySelector<HTMLElement>('[data-testid="tree-view-expander"]')!.click();
    fixture.detectChanges();

    expect(host.expandedIds()).toEqual(["work"]);
    expect(host.activated).toEqual([]);
    expect(ids()).toContain("clients");

    row("work").querySelector<HTMLElement>('[data-testid="tree-view-expander"]')!.click();
    fixture.detectChanges();
    expect(host.expandedIds()).toEqual([]);
  });

  it("activates on click, Enter and Space", () => {
    row("personal").click();
    press("personal", "Enter");
    press("personal", " ");

    expect(host.activated).toEqual(["personal", "personal", "personal"]);
  });

  it("toggles a virtual parent instead of activating it", () => {
    row("virtual").click();
    fixture.detectChanges();

    expect(host.activated).toEqual([]);
    expect(host.expandedIds()).toEqual(["virtual"]);
  });

  it("does not activate a disabled row", () => {
    row("off").click();
    expect(host.activated).toEqual([]);
  });

  describe("keyboard", () => {
    beforeEach(() => {
      host.expandedIds.set(["work", "clients"]);
      fixture.detectChanges();
    });

    it.each([
      ["ArrowDown", "work", "clients"],
      ["ArrowUp", "clients", "work"],
      ["Home", "tools", "work"],
      ["End", "work", "off"],
      ["ArrowRight", "work", "clients"],
      ["ArrowLeft", "acme", "clients"],
      ["ArrowLeft", "tools", "work"],
    ])("%s on %s focuses %s", (key, from, to) => {
      press(from, key);
      expect(focused()).toBe(to);
    });

    it("ArrowRight on a collapsed parent expands it", () => {
      press("virtual", "ArrowRight");
      expect(host.expandedIds()).toContain("virtual");
    });

    it("ArrowRight on a leaf does nothing", () => {
      press("personal", "ArrowRight");
      expect(host.expandedIds()).toEqual(["work", "clients"]);
    });

    it("ArrowLeft on an expanded parent collapses it", () => {
      press("clients", "ArrowLeft");
      expect(host.expandedIds()).toEqual(["work"]);
    });

    it("ArrowLeft on a root row does nothing", () => {
      press("personal", "ArrowLeft");
      expect(host.expandedIds()).toEqual(["work", "clients"]);
    });

    it("* expands all siblings of the focused row", () => {
      press("personal", "*");
      expect(host.expandedIds()).toEqual(["work", "clients", "virtual"]);
    });

    it("typeahead focuses the next row starting with the typed text", () => {
      press("work", "p");
      expect(focused()).toBe("personal");
    });

    it("typeahead takes a space as part of the typed text instead of activating", () => {
      host.nodes.set([
        { id: "a", label: "Alpha" },
        { id: "ws", label: "Work stuff" },
      ]);
      fixture.detectChanges();

      press("a", "w");
      press("ws", " ");
      press("ws", "s");

      expect(host.activated).toEqual([]);
      expect(focused()).toBe("ws");
    });

    it("typeahead cycles through the rows starting with a repeated character", () => {
      host.nodes.set([
        { id: "archive", label: "Archive" },
        { id: "alpha", label: "Alpha" },
        { id: "apps", label: "Apps" },
      ]);
      fixture.detectChanges();

      press("archive", "a");
      expect(focused()).toBe("alpha");
      press("alpha", "a");
      expect(focused()).toBe("apps");
    });

    describe("in a right-to-left layout", () => {
      beforeEach(() => {
        jest.spyOn(TestBed.inject(Directionality), "value", "get").mockReturnValue("rtl");
      });

      afterEach(() => jest.restoreAllMocks());

      it("ArrowLeft expands a collapsed parent", () => {
        press("virtual", "ArrowLeft");
        expect(host.expandedIds()).toContain("virtual");
      });

      it("ArrowRight moves to the parent", () => {
        press("tools", "ArrowRight");
        expect(focused()).toBe("work");
      });
    });
  });

  it("keeps focus on the row after activation", () => {
    row("personal").focus();
    press("personal", "Enter");
    expect(focused()).toBe("personal");
  });

  describe("revealId", () => {
    it("shows the path without emitting expandedIds", () => {
      host.revealId.set("acme");
      fixture.detectChanges();

      expect(ids()).toEqual(["work", "clients", "acme", "tools", "personal", "virtual", "off"]);
      expect(host.expandedIds()).toEqual([]);
    });

    it("lets the user collapse an ancestor of the revealed node", () => {
      host.expandedIds.set(["work", "clients"]);
      host.selectedId.set("acme");
      host.revealId.set("acme");
      fixture.detectChanges();

      (row("work").querySelector("[data-testid='tree-view-expander']") as HTMLElement).click();
      fixture.detectChanges();

      expect(row("work").getAttribute("aria-expanded")).toBe("false");
      expect(ids()).toEqual(["work", "personal", "virtual", "off"]);
    });

    it("collapses a revealed ancestor with ArrowLeft and expands it again with ArrowRight", () => {
      host.selectedId.set("acme");
      host.revealId.set("acme");
      fixture.detectChanges();

      press("clients", "ArrowLeft");
      expect(ids()).toEqual(["work", "clients", "tools", "personal", "virtual", "off"]);

      press("clients", "ArrowRight");
      expect(ids()).toEqual(["work", "clients", "acme", "tools", "personal", "virtual", "off"]);
    });

    it("reveals again when the revealed node changes", () => {
      host.revealId.set("acme");
      fixture.detectChanges();
      press("work", "ArrowLeft");
      host.revealId.set("tools");
      fixture.detectChanges();

      expect(row("work").getAttribute("aria-expanded")).toBe("true");
    });

    it("highlights only the selected row, never its ancestors, in expanded mode", () => {
      host.selectedId.set("acme");
      host.expandedIds.set(["work", "clients"]);
      fixture.detectChanges();
      expect(row("acme").getAttribute("style")).toContain("--color-nav-bg-brand-soft");
      expect(row("clients").getAttribute("style") ?? "").not.toContain("soft");

      host.expandedIds.set([]);
      fixture.detectChanges();
      expect(row("work").getAttribute("style") ?? "").not.toContain("soft");
      expect(row("work").getAttribute("aria-current")).toBeNull();
    });
  });

  describe("filter", () => {
    beforeEach(() => {
      host.filterable.set(true);
      fixture.detectChanges();
    });

    it("shows matches with their ancestors, expanded, without emitting", () => {
      type("acme");

      expect(ids()).toEqual(["work", "clients", "acme"]);
      expect(row("acme").querySelector(".tw-font-semibold")?.textContent).toBe("Acme");
      expect(host.expandedIds()).toEqual([]);
    });

    it("is case-insensitive and shows descendants of a matching ancestor", () => {
      type("CLIENTS");
      expect(ids()).toEqual(["work", "clients", "acme"]);
    });

    it("shows the no match text", () => {
      type("zzz");
      expect(el.querySelector('[data-testid="tree-view-no-match"]')?.textContent).toContain(
        "No folders match",
      );
      expect(el.querySelector('[data-testid="tree-view-no-match"]')?.getAttribute("role")).toBe(
        "status",
      );
    });

    it("clears on Escape", () => {
      type("acme");
      el.querySelector("input")!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      fixture.detectChanges();

      expect(ids()).toEqual(["work", "personal", "virtual", "off"]);
    });

    it("is not offered when filterable is false", () => {
      host.filterable.set(false);
      fixture.detectChanges();
      expect(el.querySelector("input")).toBeNull();
    });
  });

  describe("count", () => {
    it("does not render a count berry on any row", () => {
      host.expandedIds.set(["work", "clients"]);
      fixture.detectChanges();
      expect(el.querySelector("bit-berry")).toBeNull();
    });
  });

  describe("layout", () => {
    it("uses 40px rows and indents each level like nav-group children (1.5rem)", () => {
      host.expandedIds.set(["work", "clients"]);
      fixture.detectChanges();

      expect(row("work").classList).toContain("tw-h-10");
      expect(row("work").parentElement!.classList).toContain("tw-gap-0.5");
      expect(row("work").style.paddingInlineStart).toBe("0rem");
      expect(row("clients").style.paddingInlineStart).toBe("1.5rem");
      expect(row("acme").style.paddingInlineStart).toBe("3rem");
    });

    it("draws no guide lines of its own", () => {
      host.expandedIds.set(["work", "clients"]);
      fixture.detectChanges();

      expect(el.querySelector('[data-testid="tree-view-guide"]')).toBeNull();
    });
  });

  describe("empty", () => {
    it("shows the empty text and projected slot content", () => {
      host.nodes.set([]);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('[role="tree"]'))).toBeNull();
      const empty = el.querySelector('[data-testid="tree-view-empty"]')!;
      expect(empty.textContent).toContain("No folders yet");
      expect(empty.querySelector("button")?.textContent).toContain("Add folder");
    });
  });

  describe("rail", () => {
    const railButtons = () =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('[data-testid="tree-view-rail-item"]'));
    const railButton = (id: string) => railButtons().find((b) => b.dataset.railId === id)!;
    const flyout = () => document.body.querySelector('[data-testid="tree-view-flyout"]');
    const flyoutRows = () =>
      Array.from(document.body.querySelectorAll<HTMLElement>('[role="treeitem"]')).map(
        (r) => r.dataset.treeRowId,
      );

    beforeEach(() => {
      host.rail.set(true);
      fixture.detectChanges();
    });

    it("renders only top-level nodes as labelled icon buttons", () => {
      expect(railButtons().map((b) => b.dataset.railId)).toEqual([
        "work",
        "personal",
        "virtual",
        "off",
      ]);
      expect(rows()).toEqual([]);
      expect(railButton("work").getAttribute("aria-label")).toBe("Work, 7 items");
      expect(railButton("personal").getAttribute("aria-label")).toBe("Personal");
      expect(railButton("off").disabled).toBe(true);
    });

    it("highlights the selected node and the node containing it", () => {
      host.selectedId.set("acme");
      fixture.detectChanges();
      expect(railButton("work").getAttribute("style")).toContain("--color-nav-bg-brand-soft");
      expect(railButton("personal").getAttribute("style") ?? "").not.toContain("soft");

      host.selectedId.set("personal");
      fixture.detectChanges();
      expect(railButton("personal").getAttribute("style")).toContain("--color-nav-bg-brand-soft");
    });

    it("activates a leaf without opening a flyout", () => {
      railButton("personal").click();
      fixture.detectChanges();
      expect(host.activated).toEqual(["personal"]);
      expect(flyout()).toBeNull();
    });

    it("opens a flyout with the subtree on click and ArrowRight", () => {
      railButton("work").click();
      fixture.detectChanges();
      expect(flyout()).not.toBeNull();
      expect(flyoutRows()).toEqual(["work", "clients", "tools"]);
      expect(railButton("work").getAttribute("aria-expanded")).toBe("true");

      railButton("work").click();
      fixture.detectChanges();
      expect(flyout()).toBeNull();

      railButton("work").dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
      );
      fixture.detectChanges();
      expect(flyout()).not.toBeNull();
    });

    it("does not change expandedIds when expanding inside the flyout", () => {
      railButton("work").click();
      fixture.detectChanges();
      document.body
        .querySelector<HTMLElement>(
          '[data-tree-row-id="clients"] [data-testid="tree-view-expander"]',
        )!
        .click();
      fixture.detectChanges();
      expect(flyoutRows()).toEqual(["work", "clients", "acme", "tools"]);
      expect(host.expandedIds()).toEqual([]);
    });

    it("emits and closes the flyout when a row is activated", () => {
      railButton("work").click();
      fixture.detectChanges();
      document.body.querySelector<HTMLElement>('[data-tree-row-id="tools"]')!.click();
      fixture.detectChanges();
      expect(host.activated).toEqual(["tools"]);
      expect(flyout()).toBeNull();
    });

    it("closes on Escape and returns focus to the rail button", () => {
      railButton("work").click();
      fixture.detectChanges();
      document.body
        .querySelector<HTMLElement>('[data-tree-row-id="tools"]')!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      fixture.detectChanges();
      expect(flyout()).toBeNull();
      expect(document.activeElement).toBe(railButton("work"));
    });

    it("closes on Tab and returns focus to the rail button", () => {
      railButton("work").click();
      fixture.detectChanges();
      const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
      document.body.querySelector<HTMLElement>('[data-tree-row-id="tools"]')!.dispatchEvent(event);
      fixture.detectChanges();
      expect(event.defaultPrevented).toBe(true);
      expect(flyout()).toBeNull();
      expect(document.activeElement).toBe(railButton("work"));
    });

    it("closes when another tree's rail button is clicked", () => {
      const other = document.createElement("button");
      other.setAttribute("data-rail-id", "other");
      document.body.appendChild(other);
      try {
        railButton("work").click();
        fixture.detectChanges();
        other.click();
        fixture.detectChanges();
        expect(flyout()).toBeNull();
      } finally {
        other.remove();
      }
    });

    it("announces a tree popup and points at the open flyout", () => {
      expect(railButton("work").getAttribute("aria-haspopup")).toBe("tree");
      expect(railButton("work").getAttribute("aria-controls")).toBeNull();

      railButton("work").click();
      fixture.detectChanges();
      const flyoutId = flyout()!.id;
      expect(flyoutId).not.toBe("");
      expect(railButton("work").getAttribute("aria-controls")).toBe(flyoutId);
    });

    it("returns to the full tree when rail is turned off", () => {
      railButton("work").click();
      fixture.detectChanges();
      host.rail.set(false);
      fixture.detectChanges();
      expect(flyout()).toBeNull();
      expect(ids()).toEqual(["work", "personal", "virtual", "off"]);
    });
  });
});
