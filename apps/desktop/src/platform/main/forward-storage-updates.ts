import { Subscription } from "rxjs";

import { WindowMain } from "../../main/window.main";
import { STORAGE_UPDATE_CHANNEL } from "../storage-update-channel";

import { ElectronStorageService } from "./electron-storage.service";

/**
 * Tells the renderer which keys the main process wrote, so its `state$` follows them.
 *
 *   main state.update ──▶ ElectronStorageService ──▶ mainUpdates$ ──IPC──▶ renderer updates$
 */
export function forwardStorageUpdates(
  storageService: ElectronStorageService,
  windowMain: Pick<WindowMain, "win">,
): Subscription {
  return storageService.mainUpdates$.subscribe((update) => {
    const win = windowMain.win;
    if (win == null || win.isDestroyed()) {
      return;
    }

    win.webContents.send(STORAGE_UPDATE_CHANNEL, update);
  });
}
