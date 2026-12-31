import { EmissionBehavior, itFollowsEmissionSpec } from "@bitwarden/storage-test-utils";

import { ElectronStorageService } from "../main/electron-storage.service";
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

/** The renderer reaches the main process service through the preload script's IPC. */
function createRenderer(main: ElectronStorageService) {
  (global as any).ipc = { platform: { storage: main } };
  return new ElectronRendererStorageService();
}

// Both services store null instead of removing the key.
const KNOWN_FAILURES: EmissionBehavior[] = ["nullSave"];

describe("desktop storage emissions", () => {
  afterAll(() => {
    delete (global as any).ipc;
  });

  itFollowsEmissionSpec(
    "ElectronStorageService",
    () => new ElectronStorageService(memoryBackend()),
    KNOWN_FAILURES,
  );
  itFollowsEmissionSpec(
    "ElectronRendererStorageService",
    () => createRenderer(new ElectronStorageService(memoryBackend())),
    KNOWN_FAILURES,
  );

  it.failing("tells the renderer about writes in the main process", async () => {
    const main = new ElectronStorageService(memoryBackend());
    const renderer = createRenderer(main);
    const emissions: unknown[] = [];
    renderer.updates$.subscribe((update) => emissions.push(update));

    await main.save("key", "value");

    expect(emissions).toEqual([{ key: "key", updateType: "save" }]);
  });
});
