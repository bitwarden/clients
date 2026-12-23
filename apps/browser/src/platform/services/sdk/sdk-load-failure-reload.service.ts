import { firstValueFrom } from "rxjs";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkLoadFailedError } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { EXTENSION_SELF_RELOAD_DISK, GlobalStateProvider, KeyDefinition } from "@bitwarden/state";

const MIN_TIME_BETWEEN_RELOADS_MS = 24 * 60 * 60 * 1000;

/**
 * Time of the last reload triggered by {@link SdkLoadFailureReloadService}, in milliseconds since
 * the Unix epoch. Stored on disk so it survives the reload.
 */
export const LAST_SDK_LOAD_FAILURE_RELOAD = new KeyDefinition<number>(
  EXTENSION_SELF_RELOAD_DISK,
  "lastSdkLoadFailureReload",
  {
    deserializer: (obj) => obj,
  },
);

/**
 * Reloads the extension when the SDK fails to load because a fetch failed. Users reported that
 * the extension stays broken in this state until it is reloaded.
 *
 * Reloads at most once per 24 hours, so a failure that a reload does not fix cannot cause a
 * reload loop. Uses nothing that depends on the SDK, because it runs after the SDK failed to load.
 */
export class SdkLoadFailureReloadService {
  constructor(
    private readonly globalStateProvider: GlobalStateProvider,
    private readonly logService: LogService,
    private readonly reloadExtension: () => void,
  ) {}

  /**
   * Reloads the extension if `error` is a fetch failure and no reload happened in the last 24 hours.
   * Never throws: failures to read or write the reload time are logged and skip the reload.
   *
   * @param error The error that `SdkLoadService.Ready` rejected with.
   */
  async handleLoadFailure(error: unknown): Promise<void> {
    if (!isFetchFailure(error)) {
      return;
    }

    const lastReload = this.globalStateProvider.get(LAST_SDK_LOAD_FAILURE_RELOAD);
    const now = Date.now();

    let lastReloadTime: number | null;
    try {
      lastReloadTime = await firstValueFrom(lastReload.state$);
    } catch (storageError) {
      this.logService.error(
        "SDK failed to load. Skipped the automatic extension reload because reading the time of the last reload failed.",
        storageError,
        error,
      );
      return;
    }

    if (lastReloadTime != null && now - lastReloadTime < MIN_TIME_BETWEEN_RELOADS_MS) {
      this.logService.error(
        `SDK failed to load. Skipped the automatic extension reload because one already happened at ${new Date(lastReloadTime).toISOString()}.`,
        error,
      );
      return;
    }

    // The time is written before reloading, because the reload ends this script.
    try {
      await lastReload.update(() => now);
    } catch (storageError) {
      this.logService.error(
        "SDK failed to load. Skipped the automatic extension reload because storing the time of the reload failed.",
        storageError,
        error,
      );
      return;
    }

    this.logService.warning(
      "SDK failed to load because a fetch failed. Reloading the extension.",
      error,
    );
    this.reloadExtension();
  }
}

/**
 * Matches Chromium's error for a failed fetch. Other engines word it differently and are
 * intentionally not matched.
 */
function isFetchFailure(error: unknown): boolean {
  return (
    error instanceof SdkLoadFailedError &&
    error.cause instanceof TypeError &&
    error.cause.message === "Failed to fetch"
  );
}
