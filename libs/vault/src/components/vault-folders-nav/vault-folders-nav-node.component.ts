import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { isActive, Router } from "@angular/router";

import { NavigationModule } from "@bitwarden/components";

import { EXACT_PATH } from "../../routing/exact-path";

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

  private readonly router = inject(Router);

  /** An open group hides its row's active styles, so it's told when its own folder is in view. */
  protected readonly active = computed(() =>
    isActive(this.router.createUrlTree(this.node().route), this.router, EXACT_PATH)(),
  );
}
