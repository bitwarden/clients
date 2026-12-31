import { BrowserWindow, ipcMain, IpcMainInvokeEvent } from "electron";
import { mock } from "jest-mock-extended";

import { StorageUpdate } from "@bitwarden/storage-core";
import { itFollowsEmissionSpec } from "@bitwarden/storage-test-utils";

import { ElectronStorageService } from "../main/electron-storage.service";
import { forwardStorageUpdates } from "../main/forward-storage-updates";
import { StorageBackend } from "../main/storage/storage-backend";

import { ElectronRendererStorageService } from "./electron-renderer-storage.service";

jest.mock("electron", () => ({ ipcMain: { handle: jest.fn() } }));

function memoryBackend(): StorageBackend {
  let store: Record<string, unknown> = {};

  return {
    read: () => store,
    update: (updater) => (store = updater(store)),
    flush: () => {},
  };
}

/** Connects a renderer to `main` the way IPC and the preload script do. */
function createRenderer(main: ElectronStorageService) {
  const [, handle] = jest.mocked(ipcMain.handle).mock.lastCall!;
  const invoke = async (options: object) => handle(mock<IpcMainInvokeEvent>(), options);
  let onMainUpdate: (update: StorageUpdate) => void;
  const send = (_channel: string, update: StorageUpdate) => onMainUpdate(update);

  (global as any).ipc = {
    platform: {
      storage: {
        save: (key: string, obj: unknown) => invoke({ action: "save", key, obj }),
        remove: (key: string) => invoke({ action: "remove", key }),
        onMainUpdate: (callback: typeof onMainUpdate) => (onMainUpdate = callback),
      },
    },
  };
  forwardStorageUpdates(main, {
    win: { isDestroyed: () => false, webContents: { send } } as unknown as BrowserWindow,
  });

  return new ElectronRendererStorageService();
}

describe("desktop storage emissions", () => {
  afterAll(() => {
    delete (global as any).ipc;
  });

  itFollowsEmissionSpec(
    "ElectronStorageService",
    () => new ElectronStorageService(memoryBackend()),
  );
  itFollowsEmissionSpec("ElectronRendererStorageService", () =>
    createRenderer(new ElectronStorageService(memoryBackend())),
  );

  it("tells the renderer about writes in the main process", async () => {
    const main = new ElectronStorageService(memoryBackend());
    const renderer = createRenderer(main);
    const emissions: unknown[] = [];
    renderer.updates$.subscribe((update) => emissions.push(update));

    await main.save("key", "value");

    expect(emissions).toEqual([{ key: "key", updateType: "save" }]);
  });

  it("tells the main process about writes in the renderer", async () => {
    const main = new ElectronStorageService(memoryBackend());
    const renderer = createRenderer(main);
    const emissions: unknown[] = [];
    main.updates$.subscribe((update) => emissions.push(update));

    await renderer.save("key", "value");

    expect(emissions).toEqual([{ key: "key", updateType: "save" }]);
  });
});
