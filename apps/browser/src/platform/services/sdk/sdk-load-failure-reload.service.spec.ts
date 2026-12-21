import { mock, MockProxy } from "jest-mock-extended";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkLoadFailedError } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { FakeGlobalStateProvider } from "@bitwarden/state-test-utils";

import {
  LAST_SDK_LOAD_FAILURE_RELOAD,
  SdkLoadFailureReloadService,
} from "./sdk-load-failure-reload.service";

const HOUR_MS = 60 * 60 * 1000;
const NOW = new Date("2026-12-16T12:00:00.000Z").getTime();

describe("SdkLoadFailureReloadService", () => {
  let globalStateProvider: FakeGlobalStateProvider;
  let logService: MockProxy<LogService>;
  let reloadExtension: jest.Mock<void, []>;
  let sut: SdkLoadFailureReloadService;

  const fetchFailure = () => new SdkLoadFailedError(new TypeError("Failed to fetch"));

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);

    globalStateProvider = new FakeGlobalStateProvider();
    logService = mock<LogService>();
    reloadExtension = jest.fn();
    sut = new SdkLoadFailureReloadService(globalStateProvider, logService, reloadExtension);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("reloads and stores the reload time on a fetch failure when no reload happened before", async () => {
    const lastReload = globalStateProvider.mockFor(LAST_SDK_LOAD_FAILURE_RELOAD, null);
    const error = fetchFailure();

    await sut.handleLoadFailure(error);

    expect(reloadExtension).toHaveBeenCalledTimes(1);
    expect(lastReload.nextMock).toHaveBeenCalledWith(NOW);
    expect(logService.warning).toHaveBeenCalledWith(expect.any(String), error);
  });

  it("stores the reload time before reloading", async () => {
    const lastReload = globalStateProvider.mockFor(LAST_SDK_LOAD_FAILURE_RELOAD, null);
    reloadExtension.mockImplementation(() => {
      expect(lastReload.nextMock).toHaveBeenCalledWith(NOW);
    });

    await sut.handleLoadFailure(fetchFailure());

    expect(reloadExtension).toHaveBeenCalledTimes(1);
  });

  it("does not reload and logs an error when the last reload was less than 24 hours ago", async () => {
    const lastReloadTime = NOW - 23 * HOUR_MS;
    const lastReload = globalStateProvider.mockFor(LAST_SDK_LOAD_FAILURE_RELOAD, lastReloadTime);
    const error = fetchFailure();

    await sut.handleLoadFailure(error);

    expect(reloadExtension).not.toHaveBeenCalled();
    expect(lastReload.nextMock).not.toHaveBeenCalled();
    expect(logService.error).toHaveBeenCalledWith(
      expect.stringContaining(new Date(lastReloadTime).toISOString()),
      error,
    );
  });

  it("reloads again when the last reload was 24 hours ago or more", async () => {
    const lastReload = globalStateProvider.mockFor(
      LAST_SDK_LOAD_FAILURE_RELOAD,
      NOW - 24 * HOUR_MS,
    );

    await sut.handleLoadFailure(fetchFailure());

    expect(reloadExtension).toHaveBeenCalledTimes(1);
    expect(lastReload.nextMock).toHaveBeenCalledWith(NOW);
  });

  it.each([
    ["an SdkLoadFailedError caused by a non-TypeError", new SdkLoadFailedError(new Error("boom"))],
    [
      "an SdkLoadFailedError caused by a TypeError with another message",
      new SdkLoadFailedError(new TypeError("NetworkError when attempting to fetch resource.")),
    ],
    ["a TypeError that is not wrapped in an SdkLoadFailedError", new TypeError("Failed to fetch")],
    ["a non-error value", "Failed to fetch"],
  ])("does not reload on %s", async (_, error) => {
    const lastReload = globalStateProvider.mockFor(LAST_SDK_LOAD_FAILURE_RELOAD, null);

    await sut.handleLoadFailure(error);

    expect(reloadExtension).not.toHaveBeenCalled();
    expect(lastReload.nextMock).not.toHaveBeenCalled();
  });

  it("does not reload and logs an error when storing the reload time fails", async () => {
    const lastReload = globalStateProvider.mockFor(LAST_SDK_LOAD_FAILURE_RELOAD, null);
    const storageError = new Error("storage unavailable");
    jest.spyOn(lastReload, "update").mockRejectedValue(storageError);
    const error = fetchFailure();

    await sut.handleLoadFailure(error);

    expect(reloadExtension).not.toHaveBeenCalled();
    expect(logService.error).toHaveBeenCalledWith(expect.any(String), storageError, error);
  });
});

describe("SdkLoadFailedError", () => {
  it("keeps the original error as its cause", () => {
    const cause = new TypeError("Failed to fetch");

    const error = new SdkLoadFailedError(cause);

    expect(error.cause).toBe(cause);
    expect(error.message).toBe("SDK loading failed: TypeError: Failed to fetch");
  });
});
