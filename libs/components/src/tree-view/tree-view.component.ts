import { Directionality } from "@angular/cdk/bidi";
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  model,
  OnDestroy,
  output,
  signal,
  untracked,
  viewChildren,
} from "@angular/core";

import { IconComponent } from "../icon";
import { BitInputDirective } from "../input/input.directive";
import { TooltipDirective } from "../tooltip";

import { TreeRailItemDirective, TreeRowDirective } from "./tree-view-item.directives";
import { TreeViewNode } from "./tree-view.models";

/** Deeper levels keep the level 5 indent. */
const MAX_INDENT_LEVEL = 5;
/**
 * Indent added per nesting level (rem). Matches `TREE_DEPTH_PADDING` in
 * `navigation/nav-item.component.ts`, so rows nest like items inside a `bit-nav-group`. The
 * enclosing nav-group draws the single vertical divider; the tree draws none of its own.
 */
const INDENT_REM = 1.5;
const TYPEAHEAD_RESET_MS = 500;

interface TreeRow<T> {
  node: TreeViewNode<T>;
  level: number;
  setSize: number;
  posInSet: number;
  parentId: string | null;
  expandable: boolean;
  expanded: boolean;
  /** The label split around the filter match, or null when there is nothing to highlight. */
  parts: { before: string; match: string; after: string } | null;
}

interface NodeEntry<T> {
  node: TreeViewNode<T>;
  parentId: string | null;
  siblings: readonly TreeViewNode<T>[];
}

/**
 * A single-select tree for navigation. Parents are collapsed unless their id is in `expandedIds`
 * (or on the path to `revealId`); only rows under expanded ancestors are rendered.
 *
 * In `rail` mode the tree is reduced to its top level: one icon button per top-level node.
 * Activating a button emits `nodeActivated` and opens nothing; nested nodes are reachable only in
 * the expanded (non-rail) tree.
 */
@Component({
  selector: "bit-tree-view",
  templateUrl: "tree-view.component.html",
  imports: [
    IconComponent,
    BitInputDirective,
    TooltipDirective,
    TreeRowDirective,
    TreeRailItemDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "tw-block" },
})
export class TreeViewComponent<T = unknown> implements OnDestroy {
  readonly nodes = input.required<readonly TreeViewNode<T>[]>();
  readonly ariaLabel = input.required<string>();
  /** The selected node's id, or null. Controlled by the host. */
  readonly selectedId = input<string | null>(null);
  /**
   * When true, the selected row gets `aria-current="page"` instead of `aria-selected`.
   */
  readonly navigation = input(false, { transform: booleanAttribute });
  /** Expanded node ids. Persisted state, owned by the host. */
  readonly expandedIds = model<readonly string[]>([]);
  /**
   * Ensures the path to this node is visible without emitting or persisting anything.
   */
  readonly revealId = input<string | null>(null);
  /**
   * Collapsed presentation for the icon rail: only top-level nodes are shown, as icon buttons.
   * Nested nodes are not rendered.
   */
  readonly rail = input(false, { transform: booleanAttribute });
  readonly filterable = input(false, { transform: booleanAttribute });
  readonly filterLabel = input<string>("");
  readonly filterPlaceholder = input<string>("");
  /** Shown when `nodes` is empty. */
  readonly emptyText = input<string>("");
  /** Shown when the filter matches nothing. */
  readonly noMatchText = input<string>("");
  /** Fires on click, Enter or Space on a selectable, enabled row or rail button. */
  readonly nodeActivated = output<TreeViewNode<T>>();

  protected readonly filterText = signal("");
  private readonly focusedId = signal<string | null>(null);
  private readonly rowElements = viewChildren(TreeRowDirective);

  private readonly railButtons = viewChildren(TreeRailItemDirective);

  private readonly directionality = inject(Directionality);

  private readonly typeahead: { text: string; timer?: ReturnType<typeof setTimeout> } = {
    text: "",
  };

  private readonly index = computed(() => {
    const entries = new Map<string, NodeEntry<T>>();
    const visit = (siblings: readonly TreeViewNode<T>[], parentId: string | null) => {
      for (const node of siblings) {
        entries.set(node.id, { node, parentId, siblings });
        if (node.children?.length) {
          visit(node.children, node.id);
        }
      }
    };
    visit(this.nodes(), null);
    return entries;
  });

  private readonly query = computed(() =>
    this.filterable() && !this.rail() ? this.filterText().trim().toLowerCase() : "",
  );

  protected readonly filtering = computed(() => this.query() !== "");

  /** Ids of the ancestors of `id`, nearest first. */
  private ancestorsOf(id: string | null): string[] {
    const ancestors: string[] = [];
    const index = this.index();
    let parentId = id ? (index.get(id)?.parentId ?? null) : null;
    while (parentId !== null) {
      ancestors.push(parentId);
      parentId = index.get(parentId)?.parentId ?? null;
    }
    return ancestors;
  }

  private readonly selectedAncestors = computed(() => new Set(this.ancestorsOf(this.selectedId())));

  /**
   * The ancestors of `revealId`, open until the user collapses one. Recomputed when `revealId`
   * changes or its node first appears, so a collapse is not undone while the same node stays in
   * view.
   */
  private readonly revealSource = computed(
    () => {
      const id = this.revealId();
      return { id, held: id !== null && this.index().has(id) };
    },
    { equal: (a, b) => a.id === b.id && a.held === b.held },
  );

  private readonly revealed = linkedSignal<
    { id: string | null; held: boolean },
    ReadonlySet<string>
  >({
    source: this.revealSource,
    computation: (source) => new Set(untracked(() => this.ancestorsOf(source.id))),
  });

  private readonly effectiveExpanded = computed(() => {
    const expanded = new Set(this.expandedIds());
    for (const id of this.revealed()) {
      expanded.add(id);
    }
    return expanded;
  });

  protected readonly rows = computed<TreeRow<T>[]>(() => {
    const query = this.query();
    if (this.rail()) {
      return [];
    }
    const expanded = this.effectiveExpanded();
    const rows: TreeRow<T>[] = [];
    const lowered = new Map<TreeViewNode<T>, string>();
    const lowerLabel = (node: TreeViewNode<T>): string => {
      let label = lowered.get(node);
      if (label === undefined) {
        label = node.label.toLowerCase();
        lowered.set(node, label);
      }
      return label;
    };

    const toRow = (
      node: TreeViewNode<T>,
      level: number,
      setSize: number,
      posInSet: number,
      parentId: string | null,
      expandable: boolean,
      isExpanded: boolean,
    ): TreeRow<T> => {
      const matchStart = query ? lowerLabel(node).indexOf(query) : -1;
      return {
        node,
        level,
        setSize,
        posInSet,
        parentId,
        expandable,
        expanded: isExpanded,
        parts:
          matchStart >= 0
            ? {
                before: node.label.slice(0, matchStart),
                match: node.label.slice(matchStart, matchStart + query.length),
                after: node.label.slice(matchStart + query.length),
              }
            : null,
      };
    };

    if (!query) {
      const walk = (
        siblings: readonly TreeViewNode<T>[],
        level: number,
        parentId: string | null,
      ) => {
        siblings.forEach((node, i) => {
          const expandable = !!node.children?.length;
          const isExpanded = expandable && expanded.has(node.id);
          rows.push(toRow(node, level, siblings.length, i + 1, parentId, expandable, isExpanded));
          if (isExpanded) {
            walk(node.children!, level + 1, node.id);
          }
        });
      };
      walk(this.nodes(), 1, null);
      return rows;
    }

    // A node is shown when a label on its path matches, or when a descendant is shown.
    const included = (node: TreeViewNode<T>, pathMatched: boolean): boolean =>
      pathMatched ||
      lowerLabel(node).includes(query) ||
      !!node.children?.some((child) => included(child, false));

    const walkFiltered = (
      siblings: readonly TreeViewNode<T>[],
      level: number,
      parentId: string | null,
      pathMatched: boolean,
    ) => {
      const shown = siblings.filter((node) => included(node, pathMatched));
      shown.forEach((node, i) => {
        const matched = pathMatched || lowerLabel(node).includes(query);
        const children = node.children?.filter((child) => included(child, matched)) ?? [];
        const expandable = children.length > 0;
        rows.push(toRow(node, level, shown.length, i + 1, parentId, expandable, expandable));
        if (expandable) {
          walkFiltered(node.children!, level + 1, node.id, matched);
        }
      });
    };
    walkFiltered(this.nodes(), 1, null, false);
    return rows;
  });

  /** The row that is the tree's single tab stop. */
  protected readonly tabbableId = computed(() => {
    const rows = this.rows();
    for (const id of [this.focusedId(), this.selectedId()]) {
      if (id !== null && rows.some((row) => row.node.id === id)) {
        return id;
      }
    }
    return rows[0]?.node.id ?? null;
  });

  /** The rail button that is the rail's single tab stop. */
  protected readonly railTabbableId = computed(() => {
    const enabled = this.nodes().filter((node) => !node.disabled);
    const focused = this.focusedId();
    return (
      enabled.find((node) => node.id === focused) ??
      enabled.find((node) => this.isHighlighted(node)) ??
      enabled[0]
    )?.id;
  });

  protected isHighlighted(node: TreeViewNode<T>): boolean {
    return node.id === this.selectedId() || this.selectedAncestors().has(node.id);
  }

  protected indent(level: number): number {
    return (Math.min(level, MAX_INDENT_LEVEL) - 1) * INDENT_REM;
  }

  protected ariaCurrent(row: TreeRow<T>): "page" | null {
    return this.navigation() && row.node.id === this.selectedId() ? "page" : null;
  }

  protected ariaSelected(row: TreeRow<T>): boolean | null {
    return this.navigation() ? null : row.node.id === this.selectedId();
  }

  protected onFilterInput(event: Event) {
    this.filterText.set((event.target as HTMLInputElement).value);
  }

  protected onFilterKeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && this.filterText() !== "") {
      event.preventDefault();
      event.stopPropagation();
      this.filterText.set("");
      (event.target as HTMLInputElement).value = "";
    }
  }

  protected onRowFocus(id: string) {
    this.focusedId.set(id);
  }

  protected toggle(row: TreeRow<T>) {
    // The filtered view is temporary and expands every path to a match.
    if (!row.expandable || this.filtering()) {
      return;
    }
    this.setExpanded(row.node.id, !row.expanded);
  }

  protected activate(row: TreeRow<T>) {
    if (row.node.disabled) {
      return;
    }
    if (row.node.selectable === false) {
      this.toggle(row);
      return;
    }
    this.nodeActivated.emit(row.node);
  }

  protected onRailClick(node: TreeViewNode<T>) {
    if (!node.disabled && node.selectable !== false) {
      this.nodeActivated.emit(node);
    }
  }

  protected onRailKeydown(event: KeyboardEvent, node: TreeViewNode<T>) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const enabled = this.nodes().filter((candidate) => !candidate.disabled);
    const position = enabled.indexOf(node);
    let target: TreeViewNode<T> | undefined;
    switch (event.key) {
      case "ArrowDown":
        target = enabled[position + 1];
        break;
      case "ArrowUp":
        target = enabled[position - 1];
        break;
      case "Home":
        target = enabled[0];
        break;
      case "End":
        target = enabled[enabled.length - 1];
        break;
      default:
        return;
    }
    event.preventDefault();
    if (target) {
      this.focusedId.set(target.id);
      this.railButtons()
        .find((item) => item.nodeId() === target.id)
        ?.element.focus();
    }
  }

  private setExpanded(id: string, expand: boolean) {
    const current = this.expandedIds();
    const has = current.includes(id);
    if (expand && !has) {
      this.expandedIds.set([...current, id]);
    } else if (!expand && has) {
      this.expandedIds.set(current.filter((existing) => existing !== id));
    }
    if (!expand && this.revealed().has(id)) {
      this.revealed.update((revealed) => new Set([...revealed].filter((other) => other !== id)));
    }
  }

  private focusRow(id: string | undefined) {
    if (id === undefined) {
      return;
    }
    this.focusedId.set(id);
    this.rowElements()
      .find((item) => item.nodeId() === id)
      ?.element.focus();
  }

  protected onKeydown(event: KeyboardEvent, row: TreeRow<T>) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const rows = this.rows();
    const position = rows.indexOf(row);
    if (position < 0) {
      return;
    }
    let handled = true;

    // Left and right swap in a right-to-left layout, where children sit to the left of their parent.
    const rtl = this.directionality.value === "rtl";
    const key =
      event.key === "ArrowRight" || event.key === "ArrowLeft"
        ? (event.key === "ArrowRight") !== rtl
          ? "ArrowRight"
          : "ArrowLeft"
        : event.key;

    switch (key) {
      case "ArrowDown":
        this.focusRow(rows[position + 1]?.node.id);
        break;
      case "ArrowUp":
        this.focusRow(rows[position - 1]?.node.id);
        break;
      case "ArrowRight":
        if (row.expandable && !row.expanded) {
          this.toggle(row);
        } else if (row.expandable) {
          this.focusRow(rows[position + 1]?.node.id);
        }
        break;
      case "ArrowLeft":
        if (row.expandable && row.expanded && !this.filtering()) {
          this.toggle(row);
        } else if (row.parentId !== null) {
          this.focusRow(row.parentId);
        }
        break;
      case "Home":
        this.focusRow(rows[0].node.id);
        break;
      case "End":
        this.focusRow(rows[rows.length - 1].node.id);
        break;
      case "*":
        this.expandSiblings(row);
        break;
      case "Enter":
        this.activate(row);
        break;
      case " ":
        // Space continues a typed prefix such as "work s"; on its own it activates the row.
        if (this.typeahead.text === "") {
          this.activate(row);
        } else {
          this.typeaheadFocus(event.key, position);
        }
        break;
      default:
        handled = false;
        if (event.key.length === 1) {
          this.typeaheadFocus(event.key, position);
        }
    }

    if (handled) {
      event.preventDefault();
    }
  }

  private expandSiblings(row: TreeRow<T>) {
    if (this.filtering()) {
      return;
    }
    const siblings = this.index().get(row.node.id)?.siblings ?? [];
    const toExpand = siblings
      .filter((sibling) => sibling.children?.length)
      .map((sibling) => sibling.id);
    this.expandedIds.set([...new Set([...this.expandedIds(), ...toExpand])]);
  }

  private typeaheadFocus(char: string, position: number) {
    clearTimeout(this.typeahead.timer);
    this.typeahead.text += char.toLowerCase();
    this.typeahead.timer = setTimeout(() => (this.typeahead.text = ""), TYPEAHEAD_RESET_MS);

    const rows = this.rows();
    // One character, typed once or repeated, cycles forward through the rows that start with it; a
    // longer string may match the current row.
    const text = this.typeahead.text;
    const repeated = [...text].every((c) => c === text[0]);
    const query = repeated ? text[0] : text;
    const start = repeated ? position + 1 : position;
    for (let i = 0; i < rows.length; i++) {
      const candidate = rows[(start + i) % rows.length];
      if (candidate.node.label.toLowerCase().startsWith(query)) {
        this.focusRow(candidate.node.id);
        return;
      }
    }
  }

  ngOnDestroy() {
    clearTimeout(this.typeahead.timer);
  }
}
