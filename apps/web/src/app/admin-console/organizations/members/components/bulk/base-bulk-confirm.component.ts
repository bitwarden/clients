import { computed, Directive, inject, OnInit, signal } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { BulkUserDetails } from "./bulk-status.component";

/** One user's confirm outcome. `error` is empty or absent when the user was confirmed. */
export type BulkConfirmRow = {
  id: string;
  error?: string;
};

@Directive()
export abstract class BaseBulkConfirmComponent implements OnInit {
  protected i18nService = inject(I18nService);

  protected readonly users = signal<BulkUserDetails[]>([]);
  protected readonly excludedUsers = computed(() =>
    this.users().filter((user) => !this.isAccepted(user)),
  );
  protected readonly filteredUsers = computed(() =>
    this.users().filter((user) => this.isAccepted(user)),
  );

  protected readonly fingerprints = signal(new Map<string, string>());

  protected readonly statuses = signal(new Map<string, string>());
  protected readonly done = signal(false);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | undefined>(undefined);

  async ngOnInit() {
    if (this.filteredUsers().length <= 0) {
      this.done.set(true);
      this.loading.set(false);
      return;
    }
    try {
      this.fingerprints.set(await this.getFingerprints());
    } catch (e) {
      this.error.set((e as any)?.message ?? String(e));
    } finally {
      this.loading.set(false);
    }
  }

  submit = async () => {
    this.loading.set(true);
    try {
      const rows = await this.confirmUsers();

      const newStatuses = new Map<string, string>();
      rows.forEach((entry) => {
        const error = entry.error ? entry.error : this.i18nService.t("bulkConfirmMessage");
        newStatuses.set(entry.id, error);
      });
      this.statuses.set(newStatuses);

      this.done.set(true);
    } catch (e) {
      this.error.set((e as any)?.message ?? String(e));
    } finally {
      this.loading.set(false);
    }
  };

  /** The fingerprint phrase of each accepted user, keyed by user id, for the admin to verify. */
  protected abstract getFingerprints(): Promise<Map<string, string>>;
  /** Confirms the users whose fingerprints {@link getFingerprints} returned. */
  protected abstract confirmUsers(): Promise<BulkConfirmRow[]>;
  protected abstract isAccepted(user: BulkUserDetails): boolean;
}
