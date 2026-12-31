import { ChangeDetectionStrategy, Component, input } from "@angular/core";

import { NavigationModule } from "@bitwarden/components";

export type FolderNavNode = {
  id: string;

  name: string;

  route: string[];

  children: FolderNavNode[];
};

/**
 * One folder in the side nav. A component rather than a recursive template so each level is
 * created inside its parent group, which is where nav items read their indent from.
 */
@Component({
  selector: "vault-folders-nav-node",
  templateUrl: "./vault-folders-nav-node.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NavigationModule],
})
export class VaultFoldersNavNodeComponent {
  readonly node = input.required<FolderNavNode>();
}
