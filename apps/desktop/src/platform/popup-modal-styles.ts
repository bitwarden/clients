import { BrowserWindow } from "electron";

import { WindowState } from "./models/domain/window-state";

// change as needed, however limited by mainwindow minimum size
const popupWidth = 600;
const popupHeight = 600;

type Position = { x: number; y: number };

export function applyPopupModalStyles(
  window: BrowserWindow,
  showTrafficButtons: boolean = true,
  position?: Position,
) {
  window.unmaximize();
  window.setSize(popupWidth, popupHeight);
  window.setWindowButtonVisibility?.(showTrafficButtons);
  window.setMenuBarVisibility?.(false);
  window.setResizable(false);
  window.setAlwaysOnTop(true);

  // Adjusting from full screen is a bit more hassle
  if (window.isFullScreen()) {
    window.setFullScreen(false);
    window.once("leave-full-screen", () => {
      window.setSize(popupWidth, popupHeight);
      positionWindow(window, position);
    });
  } else {
    // If not in full screen
    positionWindow(window, position);
  }
}

function positionWindow(window: BrowserWindow, position?: Position) {
  if (position) {
    const centeredX = position.x - popupWidth / 2;
    const centeredY = position.y - popupHeight / 2;
    window.setPosition(centeredX, centeredY);
  } else {
    window.center();
  }
}

export function applyMainWindowStyles(window: BrowserWindow, existingWindowState: WindowState) {
  window.setMinimumSize(popupWidth, popupHeight);

  // need to guard against null/undefined values

  if (existingWindowState?.isMaximized) {
    // The stored width/height/x/y are the pre-maximize bounds: updateWindowState
    // never overwrites them while the window is maximized. Applying them here
    // would shrink a maximized window back to its old size. That is what
    // happened every time the app regained focus on macOS: `activate` triggers
    // a tray restore, which calls WindowMain.show(), which reapplies these
    // styles. Restore the maximized state instead.
    // Note: a fullscreen window is stored as maximized (see updateWindowState),
    // so it is restored as maximized, matching createWindow.
    if (!window.isMaximized()) {
      window.maximize();
    }
  } else {
    if (existingWindowState?.width && existingWindowState?.height) {
      window.setSize(Math.floor(existingWindowState.width), Math.floor(existingWindowState.height));
    }

    if (existingWindowState?.x && existingWindowState?.y) {
      window.setPosition(Math.floor(existingWindowState.x), Math.floor(existingWindowState.y));
    }
  }

  window.setWindowButtonVisibility?.(true);
  window.setMenuBarVisibility?.(true);
  window.setResizable(true);
  window.setAlwaysOnTop(false);
}
