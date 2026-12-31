import { Directive, inject } from "@angular/core";

import { IconTileComponent } from "../../icon-tile/icon-tile.component";

/**
 * Lets the dialog find icon tiles in its header's start slot and size them to the header.
 *
 * @internal
 */
@Directive({
  selector: "bit-icon-tile[slot=start]",
})
export class DialogHeaderIconTileDirective {
  readonly iconTile = inject(IconTileComponent);
}
