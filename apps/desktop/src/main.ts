// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import * as path from "path";

import { app } from "electron";
import { Subject, firstValueFrom } from "rxjs";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { DefaultOrganizationService } from "@bitwarden/common/admin-console/services/organization/default-organization.service";
import { DefaultPolicyService } from "@bitwarden/common/admin-console/services/policy/default-policy.service";
import { AccountServiceImplementation } from "@bitwarden/common/auth/services/account.service";
import { DefaultActiveUserAccessor } from "@bitwarden/common/auth/services/default-active-user.accessor";
import { SsoUrlService } from "@bitwarden/common/auth/sso-login";
import { ClientType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import {
  SharedUnlockSettingsService,
  DefaultSharedUnlockSettingsService,
} from "@bitwarden/common/key-management/shared-unlock";
import { RegionConfig } from "@bitwarden/common/platform/abstractions/environment.service";
import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { IpcService } from "@bitwarden/common/platform/ipc";
import { Message, MessageSender } from "@bitwarden/common/platform/messaging";
// eslint-disable-next-line no-restricted-imports -- For dependency creation
import { SubjectMessageSender } from "@bitwarden/common/platform/messaging/internal";
import { DefaultEnvironmentService } from "@bitwarden/common/platform/services/default-environment.service";
import { DefaultGovModeService } from "@bitwarden/common/platform/services/default-gov-mode.service";
import { MemoryStorageService } from "@bitwarden/common/platform/services/memory-storage.service";
import { MigrationBuilderService } from "@bitwarden/common/platform/services/migration-builder.service";
import { MigrationRunner } from "@bitwarden/common/platform/services/migration-runner";
import { DefaultSdkClientFactory } from "@bitwarden/common/platform/services/sdk/default-sdk-client-factory";
import { DefaultBiometricStateService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { NodeCryptoFunctionService } from "@bitwarden/legacy-crypto/node";
import { FlightRecorderLogRecorder } from "@bitwarden/logging";
import { DefaultManagedSettingsService } from "@bitwarden/managed-settings";
import { enableFlightRecorderCollection, FlightRecorderClient } from "@bitwarden/sdk-internal";
import {
  DefaultActiveUserStateProvider,
  DefaultDerivedStateProvider,
  DefaultGlobalStateProvider,
  DefaultSingleUserStateProvider,
  DefaultStateEventRegistrarService,
  DefaultStateProvider,
} from "@bitwarden/state-internal";
import { SerializedMemoryStorageService, StorageServiceProvider } from "@bitwarden/storage-core";

import { SSOLocalhostCallbackService } from "./auth/services/sso-localhost-callback.service";
import { DesktopAutofillMain } from "./autofill/main/main-desktop-autofill.service";
import { MainDesktopAutotypeMvpService } from "./autofill/main/main-desktop-autotype-mvp.service";
import { MainDesktopAutotypeService } from "./autofill/main/main-desktop-autotype.service";
import { MainSshAgentService } from "./autofill/main/main-ssh-agent.service";
import { DesktopAutofillSettingsService } from "./autofill/services/desktop-autofill-settings.service";
import { DesktopBiometricsService } from "./key-management/biometrics/desktop.biometrics.service";
import { MainBiometricsIPCListener } from "./key-management/biometrics/main-biometrics-ipc.listener";
import { MainBiometricsService } from "./key-management/biometrics/main-biometrics.service";
import { MenuMain } from "./main/menu/menu.main";
import { AUTOSTART_FLAG, MessagingMain } from "./main/messaging.main";
import { NativeMessagingMain } from "./main/native-messaging.main";
import { isMacAppStore } from "./main/platform-utils.main";
import { PowerMonitorMain } from "./main/power-monitor.main";
import { SsoCookieMain } from "./main/sso-cookie.main";
import { ChromiumImporterService } from "./main/tools/import/chromium-importer.service";
import { OnePasswordSsoMain } from "./main/tools/import/onepassword-sso.main";
import { TrayMain } from "./main/tray.main";
import { UpdaterMain } from "./main/updater.main";
import {
  shouldBypassXdgPortalFileDialogs,
  WindowMain,
  XDG_PORTAL_BYPASS_REQUIRED_VERSION,
} from "./main/window.main";
import { flagEnabled } from "./platform/flags";
import { ClipboardMain } from "./platform/main/clipboard.main";
import { DesktopCredentialStorageListener } from "./platform/main/desktop-credential-storage-listener";
import { ElectronStorageService } from "./platform/main/electron-storage.service";
import { FilePickerMain } from "./platform/main/file-picker.main";
import { MainSdkService } from "./platform/main/main-sdk.service";
import { SafeShell } from "./platform/main/safe-shell.main";
import { CachedBackend } from "./platform/main/storage/cached-backend";
import { ElectronStoreBackend } from "./platform/main/storage/electron-store-backend";
import { JsonFileBackend } from "./platform/main/storage/json-file-backend";
import { StorageBackend } from "./platform/main/storage/storage-backend";
import { VersionMain } from "./platform/main/version.main";
import { DesktopSettingsService } from "./platform/services/desktop-settings.service";
import { ElectronLogMainService } from "./platform/services/electron-log.main.service";
import { EphemeralValueStorageService } from "./platform/services/ephemeral-value-storage.main.service";
import { I18nMainService } from "./platform/services/i18n.main.service";
import { IpcMainService } from "./platform/services/ipc.main.service";
import { ElectronMainMessagingService } from "./services/electron-main-messaging.service";
import { MainSdkLoadService } from "./services/main-sdk-load-service";

export class Main {
  logService: ElectronLogMainService;
  i18nService: I18nMainService;
  storageService: ElectronStorageService;
  memoryStorageService: MemoryStorageService;
  memoryStorageForStateProviders: SerializedMemoryStorageService;
  messagingService: MessageSender;
  environmentService: DefaultEnvironmentService;
  govModeService: DefaultGovModeService;
  desktopCredentialStorageListener: DesktopCredentialStorageListener;
  mainBiometricsIpcListener: MainBiometricsIPCListener;
  desktopSettingsService: DesktopSettingsService;
  mainCryptoFunctionService: NodeCryptoFunctionService;
  migrationRunner: MigrationRunner;
  ssoUrlService: SsoUrlService;

  windowMain: WindowMain;
  runInBackground: boolean;
  messagingMain: MessagingMain;
  updaterMain: UpdaterMain;
  menuMain: MenuMain;
  powerMonitorMain: PowerMonitorMain;
  trayMain: TrayMain;
  biometricsService: DesktopBiometricsService;
  nativeMessagingMain: NativeMessagingMain;
  clipboardMain: ClipboardMain;
  filePickerMain: FilePickerMain;
  desktopAutofillMain: DesktopAutofillMain;
  desktopAutofillSettingsService: DesktopAutofillSettingsService;
  sharedUnlockSettingsService: SharedUnlockSettingsService;
  versionMain: VersionMain;
  shell: SafeShell;
  sshAgentService: MainSshAgentService;
  sdkLoadService: SdkLoadService;
  mainDesktopAutotypeMvpService: MainDesktopAutotypeMvpService;
  mainDesktopAutotypeService: MainDesktopAutotypeService;
  ssoCookieMain: SsoCookieMain;
  ipcService: IpcService;
  /** Read-only: main must not write policy state, the renderer would not observe it. */
  policyService: PolicyService;
  /** Set when another instance holds the single-instance lock. This process only quits. */
  private secondInstance = false;

  constructor() {
    // Set paths for portable builds
    let appDataPath = null;
    if (process.env.BITWARDEN_APPDATA_DIR != null) {
      appDataPath = process.env.BITWARDEN_APPDATA_DIR;
    } else if (process.platform === "win32" && process.env.PORTABLE_EXECUTABLE_DIR != null) {
      appDataPath = path.join(process.env.PORTABLE_EXECUTABLE_DIR, "bitwarden-appdata");
    } else if (process.platform === "linux" && process.env.SNAP_USER_DATA != null) {
      appDataPath = path.join(process.env.SNAP_USER_DATA, "appdata");
    }

    // Chromium reads its command line switches before "ready", so this has to happen here.
    if (shouldBypassXdgPortalFileDialogs()) {
      app.commandLine.appendSwitch(
        "xdg-portal-required-version",
        XDG_PORTAL_BYPASS_REQUIRED_VERSION,
      );
    }

    app.on("ready", () => {
      // on ready stuff...
    });

    if (appDataPath != null) {
      app.setPath("userData", appDataPath);
    }
    app.setPath("logs", path.join(app.getPath("userData"), "logs"));

    // The lock lives in userData, so it's taken after the path is set, and before storage so a
    // second instance never reads or writes data.json. Its argv reaches the running instance
    // through `second-instance`.
    if (!isMacAppStore() && !app.requestSingleInstanceLock()) {
      this.secondInstance = true;
      app.quit();
      return;
    }

    const args = process.argv.slice(1);
    const watch = args.some((val) => val === "--watch");

    if (watch) {
      const execName = process.platform === "win32" ? "electron.cmd" : "electron";
      // eslint-disable-next-line
      require("electron-reload")(__dirname, {
        electron: path.join(__dirname, "../../../", "node_modules", ".bin", execName),
        electronArgv: ["--inspect=5858", "--watch"],
      });
    }

    // Always read through JsonFileBackend, so a corrupt file is deleted before electron-store
    // parses it. The flag only picks which backend writes.
    const jsonFileBackend = new JsonFileBackend(app.getPath("userData"));
    const jsonFileStorageEnabled = cachedFlagEnabled(
      jsonFileBackend,
      FeatureFlag.PM47525_DesktopJsonFileStorage,
    );
    // logService is created below, but flushes only run from timers after construction.
    const storageBackend = new CachedBackend(
      jsonFileStorageEnabled ? jsonFileBackend : new ElectronStoreBackend(app.getPath("userData")),
      (error) => this.logService.error("Failed to write the storage file, will retry", error),
    );

    const flightRecorderEnabled = cachedFlagEnabled(
      storageBackend,
      FeatureFlag.PM30935_FlightRecorderTsLogging,
    );
    const flightRecorder = new FlightRecorderLogRecorder(
      SdkLoadService.Ready.then(() => new FlightRecorderClient()),
    );
    flightRecorder.setEnabled(flightRecorderEnabled);

    this.logService = new ElectronLogMainService(null, app.getPath("userData"), flightRecorder);
    this.logService.info(`JSON file storage enabled: ${jsonFileStorageEnabled}`);
    for (const message of jsonFileBackend.startupErrors) {
      this.logService.error(message);
    }

    this.storageService = new ElectronStorageService(storageBackend);
    this.memoryStorageService = new MemoryStorageService();
    this.memoryStorageForStateProviders = new SerializedMemoryStorageService();
    const storageServiceProvider = new StorageServiceProvider(
      this.storageService,
      this.memoryStorageForStateProviders,
    );
    const globalStateProvider = new DefaultGlobalStateProvider(
      storageServiceProvider,
      this.logService,
    );

    this.ssoCookieMain = new SsoCookieMain(globalStateProvider, this.logService);

    this.i18nService = new I18nMainService("en", "./locales/", globalStateProvider);

    this.sdkLoadService = new MainSdkLoadService();

    this.mainCryptoFunctionService = new NodeCryptoFunctionService();

    const stateEventRegistrarService = new DefaultStateEventRegistrarService(
      globalStateProvider,
      storageServiceProvider,
    );

    const singleUserStateProvider = new DefaultSingleUserStateProvider(
      storageServiceProvider,
      stateEventRegistrarService,
      this.logService,
    );

    const accountService = new AccountServiceImplementation(
      globalStateProvider,
      singleUserStateProvider,
    );

    const activeUserStateProvider = new DefaultActiveUserStateProvider(
      new DefaultActiveUserAccessor(accountService),
      singleUserStateProvider,
    );

    const stateProvider = new DefaultStateProvider(
      activeUserStateProvider,
      singleUserStateProvider,
      globalStateProvider,
      new DefaultDerivedStateProvider(),
    );

    this.environmentService = new DefaultEnvironmentService(
      stateProvider,
      accountService,
      process.env.ADDITIONAL_REGIONS as unknown as RegionConfig[],
    );

    this.govModeService = new DefaultGovModeService(this.environmentService);

    const sdkService = new MainSdkService(
      new DefaultSdkClientFactory(),
      this.environmentService,
      new DefaultManagedSettingsService(SdkLoadService.Ready),
    );
    this.policyService = new DefaultPolicyService(
      stateProvider,
      new DefaultOrganizationService(stateProvider),
      accountService,
      () => sdkService,
    );

    this.migrationRunner = new MigrationRunner(
      this.storageService,
      this.logService,
      new MigrationBuilderService(),
      ClientType.Desktop,
    );

    this.desktopSettingsService = new DesktopSettingsService(stateProvider, isMacAppStore());
    const biometricStateService = new DefaultBiometricStateService(stateProvider);

    this.shell = new SafeShell(this.logService);

    this.windowMain = new WindowMain(
      biometricStateService,
      this.logService,
      this.storageService,
      this.desktopSettingsService,
      this.shell,
      (arg) => this.processDeepLink(arg),
      (win) => this.trayMain.setupWindowListeners(win),
      () => this.trayMain.restoreFromTray(),
    );

    this.biometricsService = new MainBiometricsService(
      this.i18nService,
      this.windowMain,
      this.logService,
      process.platform,
      biometricStateService,
    );

    this.messagingMain = new MessagingMain(this, this.desktopSettingsService);
    this.updaterMain = new UpdaterMain(
      this.i18nService,
      this.logService,
      this.windowMain,
      this.shell,
    );

    const messageSubject = new Subject<Message<Record<string, unknown>>>();
    this.messagingService = MessageSender.combine(
      new SubjectMessageSender(messageSubject), // For local messages
      new ElectronMainMessagingService(this.windowMain, this.shell),
    );

    this.trayMain = new TrayMain(
      this.windowMain,
      this.i18nService,
      this.desktopSettingsService,
      this.messagingService,
      this.biometricsService,
    );

    messageSubject.asObservable().subscribe((message) => {
      void this.messagingMain.onMessage(message).catch((err) => {
        this.logService.error(
          "Error while handling message",
          message?.command ?? "Unknown command",
          err,
        );
      });
    });

    this.versionMain = new VersionMain(this.windowMain);

    this.powerMonitorMain = new PowerMonitorMain(this.messagingService, this.logService);
    this.menuMain = new MenuMain(
      this.i18nService,
      this.messagingService,
      this.environmentService,
      this.windowMain,
      this.updaterMain,
      this.desktopSettingsService,
      this.versionMain,
      this.shell,
    );

    this.trayMain = new TrayMain(
      this.windowMain,
      this.i18nService,
      this.desktopSettingsService,
      this.messagingService,
      this.biometricsService,
    );

    this.desktopCredentialStorageListener = new DesktopCredentialStorageListener(
      app.getName(),
      this.logService,
    );
    this.mainBiometricsIpcListener = new MainBiometricsIPCListener(
      this.biometricsService,
      this.logService,
    );

    this.sharedUnlockSettingsService = new DefaultSharedUnlockSettingsService(stateProvider);

    this.nativeMessagingMain = new NativeMessagingMain(
      this.logService,
      this.windowMain,
      app.getPath("userData"),
      app.getPath("exe"),
      app.getAppPath(),
    );

    this.ipcService = new IpcMainService(
      this.logService,
      app,
      this.nativeMessagingMain,
      this.windowMain,
    );

    this.desktopAutofillSettingsService = new DesktopAutofillSettingsService(stateProvider);

    this.clipboardMain = new ClipboardMain();
    this.clipboardMain.init();

    this.filePickerMain = new FilePickerMain(this.i18nService);
    this.filePickerMain.init();

    this.sshAgentService = new MainSshAgentService(this.logService, this.messagingService);

    new EphemeralValueStorageService();

    this.ssoUrlService = new SsoUrlService();
    new SSOLocalhostCallbackService(
      this.environmentService,
      this.messagingService,
      this.ssoUrlService,
    );

    new ChromiumImporterService();
    new OnePasswordSsoMain(this.logService, this.windowMain);

    this.desktopAutofillMain = new DesktopAutofillMain(this.logService, this.windowMain);
    void this.desktopAutofillMain.init();

    this.mainDesktopAutotypeMvpService = new MainDesktopAutotypeMvpService(
      this.logService,
      this.windowMain,
    );

    this.mainDesktopAutotypeService = new MainDesktopAutotypeService(
      this.logService,
      this.windowMain,
      this.ipcService,
    );

    // React to run in background to prevent application from quitting when using ctrl/cmd+Q.
    this.desktopSettingsService.runInBackground$.subscribe(
      (runInBackground) => (this.runInBackground = runInBackground),
    );

    // Register the quit listener.
    app.on("will-quit", (e) => {
      if (this.runInBackground) {
        // If the app is set to "keep running in the background" prevent the app from quitting
        // and instead minimize to tray.
        e.preventDefault();
        this.trayMain.hideToTray();
      } else {
        // The app is not set to run in background, proceed to quit.
        this.mainDesktopAutotypeMvpService.dispose();
        this.mainDesktopAutotypeService.dispose();
        this.storageService.dispose();
      }
    });
  }

  bootstrap() {
    if (this.secondInstance) {
      return;
    }
    this.desktopCredentialStorageListener.init();
    this.mainBiometricsIpcListener.init();
    // Run migrations first, then other things
    this.migrationRunner.run().then(
      async () => {
        const isAutostart = process.argv.some((val) => val === AUTOSTART_FLAG);

        await this.toggleHardwareAcceleration();
        // Reset modal mode to make sure main window is displayed correctly
        await this.desktopSettingsService.resetModalMode();

        // Autostart should start to tray. However showing it then hiding it quickly triggers a bug in Kwin
        // https://bugs.kde.org/show_bug.cgi?id=520724. Until it is fixed we must never call show when
        // autostart is enabled.
        const showWindow = !isAutostart;

        // Main-process bitwarden-ipc handlers should be registered after `ipcService.init()` and
        // before `windowMain.init()`, so the renderer always finds main's IPC client and handlers ready.
        await this.sdkLoadService.loadAndInit();
        await this.ipcService.init();
        // Collects the renderer's flight recorder events. Not flag-gated: the renderer checks the
        // flag before forwarding.
        try {
          await enableFlightRecorderCollection(this.ipcService.client, "DesktopMain");
        } catch (e) {
          this.logService.error("[FlightRecorder] Failed to enable collection", e);
        }
        await this.mainDesktopAutotypeService.init();

        await this.windowMain.init(showWindow);
        this.ssoCookieMain.init(this.windowMain.session);
        await this.i18nService.init();
        await this.messagingMain.init();
        // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
        // eslint-disable-next-line @typescript-eslint/no-floating-promises
        this.menuMain.init();
        const trayName = this.i18nService.t(
          flagEnabled("prereleaseBuild") ? "bitwardenBeta" : "bitwarden",
        );
        await this.trayMain.init(trayName, [
          {
            label: this.i18nService.t("lockVault"),
            enabled: false,
            id: "lockVault",
            click: () => this.messagingService.send("lockVault"),
          },
        ]);

        // Autostart starts to tray. Any auto-start mechanism must provide this flag.
        // Only hide to tray when running in the background is enabled; otherwise there
        // would be a hidden window with no tray icon to bring it back.
        if (isAutostart && (await firstValueFrom(this.desktopSettingsService.runInBackground$))) {
          this.trayMain.hideToTray();
        }

        this.powerMonitorMain.init();
        await this.updaterMain.init();

        const [ddgIntegrationEnabled] = await Promise.all([
          firstValueFrom(this.desktopAutofillSettingsService.enableDuckDuckGoBrowserIntegration$),
        ]);

        if (ddgIntegrationEnabled) {
          try {
            await this.nativeMessagingMain.generateDdgManifests();
          } catch (err) {
            this.logService.error(
              "Error while generating DuckDuckGo native messaging manifests:",
              err,
            );
          }
        }

        try {
          await this.nativeMessagingMain.generateManifests();
        } catch (err) {
          this.logService.error("Error while writing native messaging manifests:", err);
        }

        try {
          await this.nativeMessagingMain.listen();
        } catch (err) {
          this.logService.error("Error while starting the native messaging server:", err);
        }

        app.removeAsDefaultProtocolClient("bitwarden");
        if (process.env.NODE_ENV === "development" && process.platform === "win32") {
          // Fix development build on Windows requiring a different protocol client
          app.setAsDefaultProtocolClient("bitwarden", process.execPath, [
            process.argv[1],
            path.resolve(process.argv[2]),
          ]);
        } else {
          app.setAsDefaultProtocolClient("bitwarden");
        }

        // Process protocol for macOS
        app.on("open-url", (event, url) => {
          event.preventDefault();
          this.processDeepLink([url]);
        });

        // Handle window visibility events
        this.windowMain.win.on("hide", () => {
          this.messagingService.send("windowHidden");
        });
        this.windowMain.win.on("minimize", () => {
          this.messagingService.send("windowHidden");
        });
      },
      (e: any) => {
        this.logService.error("Error while running migrations:", e);
      },
    );
  }

  private processDeepLink(argv: string[]): void {
    argv
      .filter((s) => s.indexOf("bitwarden://") === 0)
      .forEach((s) => {
        this.messagingService.send("deepLink", { urlString: s });
      });
  }

  private async toggleHardwareAcceleration(): Promise<void> {
    const hardwareAcceleration = await firstValueFrom(
      this.desktopSettingsService.hardwareAcceleration$,
    );

    if (!hardwareAcceleration || process.env.ELECTRON_DISABLE_GPU) {
      this.logService.warning("Hardware acceleration is disabled");
      app.disableHardwareAcceleration();
    } else if (isMacAppStore()) {
      // We disable hardware acceleration on Mac App Store builds for iMacs with amd switchable GPUs due to:
      // https://github.com/electron/electron/issues/41346
      const gpuInfo: any = await app.getGPUInfo("basic");
      const badGpu = gpuInfo?.auxAttributes?.amdSwitchable ?? false;
      const isImac = gpuInfo?.machineModelName == "iMac";

      if (isImac && badGpu) {
        this.logService.warning(
          "Bad GPU detected, hardware acceleration is disabled for compatibility",
        );
        app.disableHardwareAcceleration();
      }
    }
  }
}

/**
 * Whether any cached server config enables `flag`. Main has no ConfigService, so it reads the
 * configs the renderer stored.
 */
function cachedFlagEnabled(storageBackend: StorageBackend, flag: FeatureFlag): boolean {
  try {
    const configs = (storageBackend.read().global_config_byServer ?? {}) as Record<
      string,
      { featureStates?: Record<string, unknown> }
    >;
    return Object.values(configs).some((config) => config?.featureStates?.[flag] === true);
  } catch {
    return false;
  }
}
