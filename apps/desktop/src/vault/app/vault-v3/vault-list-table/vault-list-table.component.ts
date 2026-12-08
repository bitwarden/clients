import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { switchMap, take } from "rxjs";

import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getOptionalUserId } from "@bitwarden/common/auth/services/account.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { filterOutNullish } from "@bitwarden/common/vault/utils/observable-utilities";
import { ButtonModule, CalloutComponent, LinkModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import {
  CipherRowMenuHandlers,
  CipherRowMenuService,
  copyPresentation$,
  DEFAULT_COPY_PRESENTATION,
  NewCipherMenuComponent,
  VaultItemsTableComponent,
  VaultItemsTableRowAction,
  VaultScope,
  VaultScopeType,
} from "@bitwarden/vault";

import { VaultItemEvent } from "../vault-items/vault-item-event";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

function cellsOf(row: Element): HTMLElement[] {
  return Array.from(row.querySelectorAll<HTMLElement>('[role="cell"]'));
}

function focusablesIn(element: Element): HTMLElement[] {
  return Array.from(element.querySelectorAll<HTMLElement>(FOCUSABLE));
}

/** Fields where Up/Down already mean something (moving the caret, changing the value). */
function isTextEntry(element: HTMLElement): boolean {
  return (
    element.isContentEditable ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement ||
    (element instanceof HTMLInputElement && element.type !== "checkbox" && element.type !== "radio")
  );
}

@Component({
  selector: "app-vault-list-table",
  templateUrl: "./vault-list-table.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    CalloutComponent,
    I18nPipe,
    LinkModule,
    NewCipherMenuComponent,
    VaultItemsTableComponent,
  ],
  host: {
    class: "tw-flex tw-flex-col",
    "(keydown)": "onKeydown($event)",
  },
})
export class VaultListTableComponent<C extends CipherViewLike> {
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly accountService = inject(AccountService);
  private readonly cipherArchiveService = inject(CipherArchiveService);
  private readonly premiumUpgradePromptService = inject(PremiumUpgradePromptService);
  private readonly cipherRowMenuService = inject(CipherRowMenuService);
  private readonly userId$ = this.accountService.activeAccount$.pipe(getOptionalUserId);

  private readonly subscriptionEndedMessaging = toSignal(
    this.userId$.pipe(
      filterOutNullish(),
      switchMap((userId) => this.cipherArchiveService.showSubscriptionEndedMessaging$(userId)),
      take(1),
    ),
    { initialValue: false },
  );

  readonly ciphers = input.required<C[]>();
  readonly folders = input<FolderView[]>([]);
  readonly collections = input<CollectionView[]>([]);
  readonly allCollections = input<CollectionView[]>([]);
  readonly scopedOrganizationId = input<OrganizationId | undefined>();
  readonly defaultCollectionId = input<string | undefined>();
  readonly organizations = input<Organization[]>([]);
  readonly orgRequiresDataOwnership = input<boolean>(false);
  readonly loading = input<boolean>(false);
  readonly canCreateCipher = input<boolean>(true);
  readonly showAddCipherBtn = input<boolean>(true);

  /** The vault scope — relayed to `vault-items-table` untouched. */
  readonly scope = input<VaultScope>();

  /** The organization the current vault scope names — relayed to `vault-items-table` untouched. */
  readonly organizationName = input<string>();

  /**
   * The shared folder the current vault scope has drilled into — relayed to `vault-items-table`
   * untouched.
   */
  readonly sharedFolderName = input<string>();

  /** The user's own folder the current vault scope names. */
  readonly folderName = input<string>();

  /** Whether the account has more than one vault — relayed to `vault-items-table` untouched. */
  readonly hasMultipleVaults = input(false);

  /** The account's active My vault items — relayed to `vault-items-table` untouched. */
  readonly myVaultItemCount = input(0);

  readonly onEvent = output<VaultItemEvent<C>>();
  readonly onAddCipher = output<CipherType>();
  readonly onAddFolder = output<void>();
  readonly onAddItemDialog = output<void>();
  readonly onImport = output<void>();

  protected readonly showPremiumCallout = computed(
    () => this.scope()?.type === VaultScopeType.Archive && this.subscriptionEndedMessaging(),
  );

  private readonly cipherRowMenuHandlers = computed<CipherRowMenuHandlers<C>>(() => ({
    edit: (item) => this.onEvent.emit({ type: "editCipher", item }),
    clone: (item) => this.onEvent.emit({ type: "clone", item }),
    assignToCollections: (item) =>
      this.onEvent.emit({ type: "assignToCollections", items: [item] }),
  }));

  protected readonly copyPresentation = toSignal(copyPresentation$(), {
    initialValue: DEFAULT_COPY_PRESENTATION,
  });

  protected readonly rowActions = computed<VaultItemsTableRowAction<C>[]>(() =>
    this.cipherRowMenuService.getRowActions<C>(this.allCollections(), this.cipherRowMenuHandlers()),
  );

  protected readonly itemAction = (item: C): void =>
    this.onEvent.emit({ type: "viewCipher", item });

  /**
   * The item whose row holds keyboard focus, or `undefined` when focus is outside the item rows.
   * Read at the moment it is needed rather than tracked from focus events, so it stays correct
   * while the window is in the background (e.g. while the native menu is open).
   */
  focusedItem(): C | undefined {
    const host = this.elementRef.nativeElement;
    const row = host.ownerDocument.activeElement?.closest("bit-row");
    if (row == null || !host.contains(row)) {
      return undefined;
    }

    const id = row.querySelector<HTMLElement>("[data-cipher-id]")?.dataset.cipherId;
    if (id == null) {
      return undefined;
    }
    return this.ciphers().find((cipher) => CipherViewLikeUtils.getId(cipher) === id);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (
      event.shiftKey ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      !(event.target instanceof HTMLElement)
    ) {
      return;
    }

    if (event.key === "Tab") {
      this.focusFirstItemOnTabFromSearch(event, event.target);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      this.moveFocusToAdjacentRow(event, event.target, event.key === "ArrowDown" ? 1 : -1);
    }
  }

  /**
   * Tab out of the table's search field moves focus straight to the first item's name, skipping
   * the toolbar controls and column headers in between. Only the search's last focusable element
   * (the input, or its clear button while there is search text) jumps, so the clear button stays
   * reachable. With no items listed, Tab follows the normal order.
   */
  private focusFirstItemOnTabFromSearch(event: KeyboardEvent, target: HTMLElement): void {
    const search = target.closest("bit-search");
    if (search == null || !this.elementRef.nativeElement.contains(search)) {
      return;
    }

    const focusables = search.querySelectorAll<HTMLElement>("input, button");
    if (target !== focusables[focusables.length - 1]) {
      return;
    }

    const firstItemName = this.elementRef.nativeElement.querySelector<HTMLElement>(
      "bit-row [vaultTableRowName]",
    );
    if (firstItemName == null) {
      return;
    }

    event.preventDefault();
    firstItemName.focus();
  }

  /**
   * Up/Down on a control inside an item row moves focus to the same control in the row above or
   * below: same column, same position within the cell. If that row's cell has fewer controls, the
   * last one in the cell is used; if it has none, the row's name. Item rows are rendered a little
   * beyond the visible area, so the adjacent row is in the DOM and focusing it scrolls it into view.
   */
  private moveFocusToAdjacentRow(event: KeyboardEvent, target: HTMLElement, step: 1 | -1): void {
    const row = target.closest("bit-row");
    if (row == null || !this.elementRef.nativeElement.contains(row) || isTextEntry(target)) {
      return;
    }

    const rows = Array.from(this.elementRef.nativeElement.querySelectorAll("bit-row"));
    const nextRow = rows[rows.indexOf(row) + step];
    if (nextRow == null) {
      return;
    }

    const cell = target.closest<HTMLElement>('[role="cell"]');
    const cellIndex = cell == null ? -1 : cellsOf(row).indexOf(cell);
    const indexInCell = cell == null ? -1 : focusablesIn(cell).indexOf(target);

    const nextCell = cellsOf(nextRow)[cellIndex];
    const nextCellFocusables = nextCell == null ? [] : focusablesIn(nextCell);
    const destination =
      nextCellFocusables[Math.min(indexInCell, nextCellFocusables.length - 1)] ??
      nextRow.querySelector<HTMLElement>("[vaultTableRowName]") ??
      focusablesIn(nextRow)[0];
    if (destination == null) {
      return;
    }

    event.preventDefault();
    destination.focus();
  }

  async navigateToGetPremium(): Promise<void> {
    await this.premiumUpgradePromptService.promptForPremium();
  }
}
