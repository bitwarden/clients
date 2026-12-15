import * as fs from "fs";
import * as path from "path";

jest.mock("electron", () => ({
  dialog: {},
  ipcMain: { on: jest.fn() },
  Notification: jest.fn(),
}));
jest.mock("electron-log", () => ({}));
jest.mock("electron-updater", () => ({ autoUpdater: { on: jest.fn() } }));
jest.mock("./window.main", () => ({ WindowMain: jest.fn() }));

import { isWindowsMsi, MSI_INSTALL_MARKER } from "./updater.main";

describe("isWindowsMsi", () => {
  const originalPlatform = process.platform;
  const markerPath = path.join(path.dirname(process.execPath), MSI_INSTALL_MARKER);
  let existsSync: jest.SpyInstance;

  const setPlatform = (platform: NodeJS.Platform) => {
    Object.defineProperty(process, "platform", { value: platform, configurable: true });
  };

  beforeEach(() => {
    existsSync = jest.spyOn(fs, "existsSync");
  });

  afterEach(() => {
    Object.defineProperty(process, "platform", { value: originalPlatform, configurable: true });
    existsSync.mockRestore();
  });

  it("is true on Windows when the MSI marker is next to the executable", () => {
    setPlatform("win32");
    existsSync.mockImplementation((file) => file === markerPath);

    expect(isWindowsMsi()).toBe(true);
  });

  it("is false on Windows without the MSI marker", () => {
    setPlatform("win32");
    existsSync.mockReturnValue(false);

    expect(isWindowsMsi()).toBe(false);
  });

  it("is false on other platforms, even with the marker", () => {
    setPlatform("darwin");
    existsSync.mockReturnValue(true);

    expect(isWindowsMsi()).toBe(false);
  });
});
