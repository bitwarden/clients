import { Injectable } from "@angular/core";
import { BehaviorSubject, Observable } from "rxjs";

/**
 * Signals when sections should re-read setting state that has no observable, e.g. whether a PIN
 * is set. Emits once when Settings opens, whenever the user starts a search, and when a section's
 * component changes such state.
 */
@Injectable()
export class SettingsSearchRefresh {
  private readonly refreshes = new BehaviorSubject<void>(undefined);

  readonly refreshes$: Observable<void> = this.refreshes.asObservable();

  refresh() {
    this.refreshes.next();
  }
}
