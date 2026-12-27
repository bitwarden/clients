import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import {
  VaultTimeout,
  VaultTimeoutSettingsService,
  VaultTimeoutStringType,
} from "@bitwarden/common/key-management/vault-timeout";
import { UserId } from "@bitwarden/common/types/guid";

import {
  FILE_PICKER_EXEMPTION_MS,
  ImportFilePickerExemption,
} from "./import-file-picker-exemption";

describe("ImportFilePickerExemption", () => {
  const userId = "user-1" as UserId;
  const now = 1_000_000;
  const flush = () => new Promise(process.nextTick);

  let settings: MockProxy<VaultTimeoutSettingsService>;
  let suppressedUntil$: BehaviorSubject<number | null>;
  let fileInput: HTMLInputElement;
  let stop: () => void;

  const dispatch = (target: EventTarget, type: string) => {
    target.dispatchEvent(new Event(type, { bubbles: true }));
  };

  beforeEach(() => {
    jest.spyOn(Date, "now").mockReturnValue(now);

    suppressedUntil$ = new BehaviorSubject<number | null>(null);
    settings = mock<VaultTimeoutSettingsService>();
    settings.getVaultTimeoutByUserId$.mockReturnValue(of(0));
    settings.vaultTimeoutSuppressedUntil$.mockReturnValue(suppressedUntil$);
    settings.suppressVaultTimeout.mockImplementation(async (until) => {
      suppressedUntil$.next(until);
    });
    settings.clearVaultTimeoutSuppression.mockImplementation(async () => {
      suppressedUntil$.next(null);
    });

    fileInput = document.createElement("input");
    fileInput.type = "file";
    document.body.appendChild(fileInput);

    stop = new ImportFilePickerExemption(settings, userId).watch(document, window);
  });

  afterEach(() => {
    stop();
    fileInput.remove();
    jest.restoreAllMocks();
  });

  it("suppresses the timeout for a fixed time when a file picker opens", async () => {
    dispatch(fileInput, "click");
    await flush();

    expect(settings.suppressVaultTimeout).toHaveBeenCalledTimes(1);
    expect(settings.suppressVaultTimeout).toHaveBeenCalledWith(
      now + FILE_PICKER_EXEMPTION_MS,
      userId,
    );
  });

  it.each([
    VaultTimeoutStringType.OnLocked,
    VaultTimeoutStringType.Never,
    VaultTimeoutStringType.OnRestart,
  ])("does not suppress when the timeout is %s", async (timeout: VaultTimeout) => {
    settings.getVaultTimeoutByUserId$.mockReturnValue(of(timeout));

    dispatch(fileInput, "click");
    await flush();

    expect(settings.suppressVaultTimeout).not.toHaveBeenCalled();
  });

  it("ignores clicks on anything that is not a file input", async () => {
    const button = document.createElement("button");
    const textInput = document.createElement("input");
    document.body.append(button, textInput);

    dispatch(button, "click");
    dispatch(textInput, "click");
    await flush();

    expect(settings.suppressVaultTimeout).not.toHaveBeenCalled();
    button.remove();
    textInput.remove();
  });

  it.each(["change", "cancel"])("ends the exemption when the picker fires %s", async (type) => {
    dispatch(fileInput, "click");
    await flush();

    dispatch(fileInput, type);
    await flush();

    expect(settings.clearVaultTimeoutSuppression).toHaveBeenCalledWith(userId);
  });

  it("ends the exemption when the window regains focus", async () => {
    dispatch(fileInput, "click");
    await flush();

    dispatch(window, "focus");
    await flush();

    expect(settings.clearVaultTimeoutSuppression).toHaveBeenCalledWith(userId);
  });

  it("does nothing on focus or close when no picker was opened", async () => {
    dispatch(window, "focus");
    dispatch(fileInput, "change");
    await flush();

    expect(settings.clearVaultTimeoutSuppression).not.toHaveBeenCalled();
  });

  it("does not clear a suppression that is not its own", async () => {
    dispatch(fileInput, "click");
    await flush();
    suppressedUntil$.next(now + 5 * 60_000);

    dispatch(fileInput, "change");
    await flush();

    expect(settings.clearVaultTimeoutSuppression).not.toHaveBeenCalled();
  });

  it("does not shorten a longer suppression, or clear it later", async () => {
    suppressedUntil$.next(now + 5 * 60_000);

    dispatch(fileInput, "click");
    await flush();
    dispatch(fileInput, "change");
    await flush();

    expect(settings.suppressVaultTimeout).not.toHaveBeenCalled();
    expect(settings.clearVaultTimeoutSuppression).not.toHaveBeenCalled();
  });

  it("stops listening and ends any exemption when stopped", async () => {
    dispatch(fileInput, "click");
    await flush();

    stop();
    await flush();
    expect(settings.clearVaultTimeoutSuppression).toHaveBeenCalledWith(userId);

    settings.suppressVaultTimeout.mockClear();
    dispatch(fileInput, "click");
    await flush();
    expect(settings.suppressVaultTimeout).not.toHaveBeenCalled();
  });

  it("does not throw when suppressing fails", async () => {
    settings.suppressVaultTimeout.mockRejectedValue(new Error("write failed"));

    expect(() => dispatch(fileInput, "click")).not.toThrow();
    await flush();
  });
});
