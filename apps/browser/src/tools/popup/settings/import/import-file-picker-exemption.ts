import { firstValueFrom } from "rxjs";

import {
  isVaultTimeoutTypeNumeric,
  VaultTimeoutSettingsService,
} from "@bitwarden/common/key-management/vault-timeout";
import { UserId } from "@bitwarden/common/types/guid";

export const FILE_PICKER_EXEMPTION_MS = 60_000;

/**
 * A native file picker takes OS focus from the import tab, which would let the vault timeout fire
 * mid-pick. While a picker is open, and for at most `FILE_PICKER_EXEMPTION_MS`, the timeout is
 * suppressed. Nothing else gets this: switching to another app still times out as configured.
 */
export class ImportFilePickerExemption {
  private until: number | null = null;

  constructor(
    private readonly vaultTimeoutSettingsService: VaultTimeoutSettingsService,
    private readonly userId: UserId,
  ) {}

  /** Starts watching for file pickers. Returns a function that stops watching and ends any exemption. */
  watch(doc: Document, win: Window): () => void {
    const isFileInput = (event: Event) =>
      event.target instanceof HTMLInputElement && event.target.type === "file";
    const onOpen = (event: Event) => {
      if (isFileInput(event)) {
        void this.start().catch((): void => undefined);
      }
    };
    const onClose = (event: Event) => {
      if (isFileInput(event)) {
        void this.end().catch((): void => undefined);
      }
    };
    const onFocus = (): void => {
      void this.end().catch((): void => undefined);
    };

    // Capture phase: the file input is a hidden control opened by script.
    doc.addEventListener("click", onOpen, true);
    doc.addEventListener("change", onClose, true);
    doc.addEventListener("cancel", onClose, true);
    win.addEventListener("focus", onFocus);

    return () => {
      doc.removeEventListener("click", onOpen, true);
      doc.removeEventListener("change", onClose, true);
      doc.removeEventListener("cancel", onClose, true);
      win.removeEventListener("focus", onFocus);
      void this.end().catch((): void => undefined);
    };
  }

  private async start(): Promise<void> {
    // Only numeric timeouts are enforced by the interval check. Suppressing would just skip "On system lock".
    const timeout = await firstValueFrom(
      this.vaultTimeoutSettingsService.getVaultTimeoutByUserId$(this.userId),
    );
    if (!isVaultTimeoutTypeNumeric(timeout)) {
      return;
    }
    const until = Date.now() + FILE_PICKER_EXEMPTION_MS;
    const current = await firstValueFrom(
      this.vaultTimeoutSettingsService.vaultTimeoutSuppressedUntil$(this.userId),
    );
    // A longer suppression set by something else stands, and is not ours to clear.
    if (current != null && current >= until) {
      return;
    }
    this.until = until;
    await this.vaultTimeoutSettingsService.suppressVaultTimeout(until, this.userId);
  }

  private async end(): Promise<void> {
    const ours = this.until;
    this.until = null;
    if (ours == null) {
      return;
    }
    const current = await firstValueFrom(
      this.vaultTimeoutSettingsService.vaultTimeoutSuppressedUntil$(this.userId),
    );
    if (current === ours) {
      await this.vaultTimeoutSettingsService.clearVaultTimeoutSuppression(this.userId);
    }
  }
}
