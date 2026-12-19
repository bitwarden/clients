import type { BrowserWindow } from "electron";

// popup-modal-styles.ts imports BrowserWindow from electron, which needs the
// electron runtime. Mock the surface the module touches on import so it can
// be loaded in Jest.
jest.mock("electron", () => ({
  BrowserWindow: jest.fn(),
}));

import { WindowState } from "./models/domain/window-state";
import { applyMainWindowStyles } from "./popup-modal-styles";

function makeWindow(overrides: Record<string, jest.Mock> = {}): BrowserWindow {
  return {
    setMinimumSize: jest.fn(),
    setSize: jest.fn(),
    setPosition: jest.fn(),
    setWindowButtonVisibility: jest.fn(),
    setMenuBarVisibility: jest.fn(),
    setResizable: jest.fn(),
    setAlwaysOnTop: jest.fn(),
    maximize: jest.fn(),
    isMaximized: jest.fn(() => false),
    ...overrides,
  } as unknown as BrowserWindow;
}

describe("applyMainWindowStyles", () => {
  it("restores the maximized state instead of applying the stored pre-maximize bounds", () => {
    const win = makeWindow({ isMaximized: jest.fn(() => false) });
    // The stored bounds are the pre-maximize size: updateWindowState never
    // overwrites them while the window is maximized.
    const state = { width: 950, height: 790, x: 100, y: 100, isMaximized: true } as WindowState;

    applyMainWindowStyles(win, state);

    expect(win.setSize).not.toHaveBeenCalled();
    expect(win.setPosition).not.toHaveBeenCalled();
    expect(win.maximize).toHaveBeenCalledTimes(1);
  });

  it("does not re-maximize a window that is already maximized", () => {
    const win = makeWindow({ isMaximized: jest.fn(() => true) });
    const state = { width: 950, height: 790, x: 100, y: 100, isMaximized: true } as WindowState;

    applyMainWindowStyles(win, state);

    expect(win.setSize).not.toHaveBeenCalled();
    expect(win.setPosition).not.toHaveBeenCalled();
    expect(win.maximize).not.toHaveBeenCalled();
  });

  it("applies the stored bounds when the window was not maximized", () => {
    const win = makeWindow();
    const state = { width: 950, height: 790, x: 100, y: 100, isMaximized: false } as WindowState;

    applyMainWindowStyles(win, state);

    expect(win.setSize).toHaveBeenCalledWith(950, 790);
    expect(win.setPosition).toHaveBeenCalledWith(100, 100);
    expect(win.maximize).not.toHaveBeenCalled();
  });

  it("does not crash on a null state", () => {
    const win = makeWindow();

    applyMainWindowStyles(win, null);

    expect(win.setSize).not.toHaveBeenCalled();
    expect(win.setPosition).not.toHaveBeenCalled();
    expect(win.maximize).not.toHaveBeenCalled();
  });
});
