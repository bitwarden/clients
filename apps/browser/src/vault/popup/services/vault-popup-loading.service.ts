import { inject, Injectable } from "@angular/core";
import { combineLatest, map, shareReplay, startWith } from "rxjs";

import { VaultCopyButtonsService } from "@bitwarden/vault";

import { VaultPopupItemsService } from "./vault-popup-items.service";
import { VaultPopupListTableFiltersService } from "./vault-popup-list-table-filters.service";

@Injectable({
  providedIn: "root",
})
export class VaultPopupLoadingService {
  private vaultPopupItemsService = inject(VaultPopupItemsService);
  private vaultPopupListTableFiltersService = inject(VaultPopupListTableFiltersService);
  private vaultCopyButtonsService = inject(VaultCopyButtonsService);

  private readonly listFiltersPopulated$ = combineLatest([
    this.vaultPopupListTableFiltersService.organizations$,
    this.vaultPopupListTableFiltersService.collections$,
    this.vaultPopupListTableFiltersService.folders$,
  ]);

  /** Loading state of the vault */
  loading$ = combineLatest([
    this.vaultPopupItemsService.loading$,
    this.listFiltersPopulated$,
    // Added as a dependency to avoid flashing the copyActions on slower devices
    this.vaultCopyButtonsService.showQuickCopyActions$,
  ]).pipe(
    map(([itemsLoading, filters]) => itemsLoading || !filters),
    shareReplay({ bufferSize: 1, refCount: true }),
    startWith(true),
  );
}
