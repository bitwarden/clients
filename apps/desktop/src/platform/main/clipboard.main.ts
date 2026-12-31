import { app, clipboard, ClipboardItem, ipcMain, type Event } from "electron";

import { clipboards } from "@bitwarden/desktop-napi";

import { isLinux } from "../../main/platform-utils.main";
import { ClipboardWriteMessage } from "../types/clipboard";

const PASSWORD_MANAGER_HINT_MIME =
  'electron application/osclipboard;format="x-kde-passwordManagerHint"';
const PASSWORD_MANAGER_HINT_VALUE = "secret";

export class ClipboardMain {
  lastSavedValue: string | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  private pendingWrites = 0;
  private quitHandled = false;

  init() {
    app.on("before-quit", (event: Event) => {
      if (this.quitHandled) {
        return;
      }

      if (this.lastSavedValue == null && this.pendingWrites === 0) {
        return;
      }

      event.preventDefault();
      this.quitHandled = true;
      void this.clearSavedClipboardOnQuit();
    });

    ipcMain.handle("clipboard.read", () => {
      return this.readClipboard();
    });

    ipcMain.handle("clipboard.write", async (_event, message: ClipboardWriteMessage) => {
      this.validateWriteMessage(message);
      return this.enqueueWrite(message.text, message.password ?? false);
    });
  }

  private validateWriteMessage(message: ClipboardWriteMessage): void {
    if (message == null || typeof message.text !== "string") {
      throw new TypeError("Invalid clipboard write message: text must be a string");
    }

    if (message.password !== undefined && typeof message.password !== "boolean") {
      throw new TypeError("Invalid clipboard write message: password must be a boolean");
    }
  }

  private enqueueWrite(text: string, password: boolean): Promise<void> {
    this.pendingWrites += 1;
    const writeTask = this.writeQueue
      .catch(() => {
        return;
      })
      .then(async () => {
        await this.writeClipboard(text, password);
        this.lastSavedValue = text.length > 0 ? text : null;
      })
      .finally(() => {
        this.pendingWrites -= 1;
      });

    this.writeQueue = writeTask;
    return writeTask;
  }

  private async clearSavedClipboardOnQuit(): Promise<void> {
    try {
      await this.writeQueue.catch(() => {
        return;
      });

      const expectedValue = this.lastSavedValue;
      if (expectedValue == null) {
        return;
      }

      const clipboardNow = await this.readClipboard();
      if (clipboardNow === expectedValue) {
        await this.writeClipboard("", false);
      }
    } catch {
      return;
    } finally {
      this.lastSavedValue = null;
      app.quit();
    }
  }

  private readClipboard(): Promise<string> {
    if (isLinux()) {
      return clipboard.readText();
    }

    return clipboards.read();
  }

  private async writeClipboard(text: string, password: boolean): Promise<void> {
    if (isLinux()) {
      if (password && text.length > 0) {
        await clipboard.write([
          new ClipboardItem({
            "text/plain": text,
            [PASSWORD_MANAGER_HINT_MIME]: PASSWORD_MANAGER_HINT_VALUE,
          }),
        ]);
        return;
      }

      await clipboard.writeText(text);
      return;
    }

    return clipboards.write(text, password);
  }
}
