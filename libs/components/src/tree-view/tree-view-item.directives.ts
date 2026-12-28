import { Directive, ElementRef, inject, input } from "@angular/core";

/** Marks a tree row so the tree can find its element by node id. */
@Directive({
  selector: "[bitTreeRow]",
  host: { "[attr.data-tree-row-id]": "nodeId()" },
})
export class TreeRowDirective {
  readonly nodeId = input<string | undefined>(undefined, { alias: "bitTreeRow" });
  readonly element: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
}

/** Marks a rail button so the tree can find its element by node id. */
@Directive({
  selector: "[bitTreeRailItem]",
  host: { "[attr.data-rail-id]": "nodeId()" },
})
export class TreeRailItemDirective {
  readonly nodeId = input<string | undefined>(undefined, { alias: "bitTreeRailItem" });
  readonly element: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
}
