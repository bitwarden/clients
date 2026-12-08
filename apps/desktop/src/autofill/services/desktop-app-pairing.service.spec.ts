import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom, toArray } from "rxjs";

import {
  AUTOTYPE_PAIRING_DATA_SCHEMA_VERSION,
  AutotypePairingPackagingType,
} from "@bitwarden/common/desktop-native/models/autotype-pairing-data";
import { DesktopAutotypePairingUri } from "@bitwarden/common/desktop-native/models/desktop-autotype-pairing-uri";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { IpcService } from "@bitwarden/common/platform/ipc";
import { IpcClient, autotypeRequestListRunningApps } from "@bitwarden/sdk-internal";

import {
  DesktopAppPairingService,
  LIST_RUNNING_APPS_TIMEOUT_MS,
} from "./desktop-app-pairing.service";

jest.mock("@bitwarden/sdk-internal", () => ({
  autotypeRequestListRunningApps: jest.fn(),
}));

jest.mock("@bitwarden/common/platform/abstractions/sdk/sdk-load.service", () => ({
  SdkLoadService: { Ready: Promise.resolve() },
}));

describe("DesktopAppPairingService", () => {
  const runningApps = [
    { name: "Notepad", path: "%WINDIR%\\notepad.exe" },
    { name: "App", path: "%LOCALAPPDATA%\\App\\app.exe" },
  ];
  // 2026-12-01T00:00:00.123Z
  const now = 1796083200123;

  let ipcClient: IpcClient;
  let logService: MockProxy<LogService>;
  let service: DesktopAppPairingService;
  // Stands in for the signal `AbortSignal.timeout(...)` returns, so tests can time out on demand
  let timeoutController: AbortController;

  // The desktop test environment's jsdom predates the `AbortSignal.timeout` and `AbortSignal.any`
  // statics, which Electron provides, so they're replaced for each test
  const originalTimeout = (AbortSignal as any).timeout;
  const originalAny = (AbortSignal as any).any;
  const originalIpc = (global as any).ipc;

  const requestSignal = (): AbortSignal =>
    (autotypeRequestListRunningApps as jest.Mock).mock.calls[0][1];
  const getRunningApps = () => firstValueFrom(service.getRunningApps$());
  const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

  // Makes the request wait until its signal aborts, then fail the way an aborted request does
  function waitingRequest() {
    (autotypeRequestListRunningApps as jest.Mock).mockImplementation(
      (_client: IpcClient, signal: AbortSignal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }),
        ),
    );
  }

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Date, "now").mockReturnValue(now);

    timeoutController = new AbortController();
    (AbortSignal as any).timeout = jest.fn(() => timeoutController.signal);
    (AbortSignal as any).any = (signals: AbortSignal[]) => {
      const controller = new AbortController();
      for (const signal of signals) {
        if (signal.aborted) {
          controller.abort(signal.reason);
          break;
        }
        signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true });
      }
      return controller.signal;
    };
    (global as any).ipc = { platform: { isWindowsStore: false } };

    (autotypeRequestListRunningApps as jest.Mock).mockResolvedValue({ apps: runningApps });

    ipcClient = {} as IpcClient;
    logService = mock<LogService>();

    TestBed.configureTestingModule({
      providers: [
        DesktopAppPairingService,
        { provide: IpcService, useValue: mock<IpcService>({ client: ipcClient }) },
        { provide: LogService, useValue: logService },
      ],
    });
    service = TestBed.inject(DesktopAppPairingService);
  });

  afterEach(() => {
    (AbortSignal as any).timeout = originalTimeout;
    (AbortSignal as any).any = originalAny;
    (global as any).ipc = originalIpc;
    jest.restoreAllMocks();
  });

  it("requests the running apps from the main process over encrypted IPC", async () => {
    await getRunningApps();

    expect(autotypeRequestListRunningApps).toHaveBeenCalledTimes(1);
    expect(autotypeRequestListRunningApps).toHaveBeenCalledWith(ipcClient, expect.any(AbortSignal));
  });

  it("doesn't send a request until it's subscribed to", () => {
    service.getRunningApps$();

    expect(autotypeRequestListRunningApps).not.toHaveBeenCalled();
  });

  it("sends a new request for each subscription", async () => {
    const runningApps$ = service.getRunningApps$();

    await firstValueFrom(runningApps$);
    await firstValueFrom(runningApps$);

    expect(autotypeRequestListRunningApps).toHaveBeenCalledTimes(2);
  });

  it("emits the list once and completes", async () => {
    const emitted = await firstValueFrom(service.getRunningApps$().pipe(toArray()));

    expect(emitted).toHaveLength(1);
  });

  it("emits a pairing URI for each running app, in the order they were listed", async () => {
    const pairingUris = await getRunningApps();

    expect(pairingUris.map((pairingUri) => pairingUri.data)).toEqual([
      {
        metadata: {
          schemaVersion: { ...AUTOTYPE_PAIRING_DATA_SCHEMA_VERSION },
          pairingTimestamp: 1796083200,
        },
        appData: { name: "Notepad", normalizedPath: "%WINDIR%\\notepad.exe" },
        clientData: { packagingType: AutotypePairingPackagingType.WindowsExe },
      },
      {
        metadata: {
          schemaVersion: { ...AUTOTYPE_PAIRING_DATA_SCHEMA_VERSION },
          pairingTimestamp: 1796083200,
        },
        appData: { name: "App", normalizedPath: "%LOCALAPPDATA%\\App\\app.exe" },
        clientData: { packagingType: AutotypePairingPackagingType.WindowsExe },
      },
    ]);
  });

  it("emits pairing URIs that are written in the current format and can be read back", async () => {
    const [pairingUri] = await getRunningApps();

    expect(pairingUri.version).toBe(DesktopAutotypePairingUri.CurrentVersion);
    expect(DesktopAutotypePairingUri.fromString(pairingUri.toString())?.data).toEqual(
      pairingUri.data,
    );
  });

  it("pairs the apps with the MSIX packaging type on a Microsoft Store install", async () => {
    (global as any).ipc.platform.isWindowsStore = true;

    const pairingUris = await getRunningApps();

    expect(pairingUris.map((pairingUri) => pairingUri.data.clientData.packagingType)).toEqual([
      AutotypePairingPackagingType.WindowsMsix,
      AutotypePairingPackagingType.WindowsMsix,
    ]);
  });

  it("skips running apps with an empty name or path", async () => {
    (autotypeRequestListRunningApps as jest.Mock).mockResolvedValue({
      apps: [
        { name: "", path: "C:\\Program Files\\NoName\\noname.exe" },
        { name: "No Path", path: "" },
        { name: "Notepad", path: "%WINDIR%\\notepad.exe" },
      ],
    });

    const pairingUris = await getRunningApps();

    expect(pairingUris.map((pairingUri) => pairingUri.data.appData.name)).toEqual(["Notepad"]);
  });

  it("emits an empty list when no apps are running", async () => {
    (autotypeRequestListRunningApps as jest.Mock).mockResolvedValue({ apps: [] });

    await expect(getRunningApps()).resolves.toEqual([]);
  });

  it("doesn't log the running apps", async () => {
    await getRunningApps();

    expect(logService.debug).not.toHaveBeenCalled();
    expect(logService.info).not.toHaveBeenCalled();
    expect(logService.warning).not.toHaveBeenCalled();
    expect(logService.error).not.toHaveBeenCalled();
  });

  it("emits null and logs an error when the request fails", async () => {
    const error = new Error("request failed");
    (autotypeRequestListRunningApps as jest.Mock).mockRejectedValue(error);

    await expect(getRunningApps()).resolves.toBeNull();

    expect(logService.error).toHaveBeenCalledWith(
      "Failed to list the running apps for Autotype.",
      error,
    );
  });

  it("times the request out after 5 seconds, then emits null and logs an error", async () => {
    waitingRequest();
    const pairingUris = getRunningApps();

    expect(AbortSignal.timeout).toHaveBeenCalledWith(LIST_RUNNING_APPS_TIMEOUT_MS);
    expect(LIST_RUNNING_APPS_TIMEOUT_MS).toBe(5_000);
    expect(requestSignal().aborted).toBe(false);

    timeoutController.abort();
    expect(requestSignal().aborted).toBe(true);

    await expect(pairingUris).resolves.toBeNull();
    expect(logService.error).toHaveBeenCalledWith(
      "Failed to list the running apps for Autotype.",
      expect.any(Error),
    );
  });

  it("aborts the request when it's unsubscribed from before the list arrives", () => {
    waitingRequest();
    const subscription = service.getRunningApps$().subscribe();
    expect(requestSignal().aborted).toBe(false);

    subscription.unsubscribe();

    expect(requestSignal().aborted).toBe(true);
  });

  it("doesn't emit or log an error when it's unsubscribed from before the list arrives", async () => {
    waitingRequest();
    const next = jest.fn();
    const subscription = service.getRunningApps$().subscribe(next);

    subscription.unsubscribe();
    await flushPromises();

    expect(next).not.toHaveBeenCalled();
    expect(logService.error).not.toHaveBeenCalled();
  });
});
