import { LiveAnnouncer } from "@angular/cdk/a11y";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Validators } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, map, of, Subject, throwError } from "rxjs";

import { AbstractThemingService } from "@bitwarden/angular/platform/services/theming/theming.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ClientType } from "@bitwarden/common/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ThemeTypes } from "@bitwarden/common/platform/enums";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { DialogService, ToastService } from "@bitwarden/components";

import { KeeperAuthError, KeeperAuthErrorCode } from "../../importers/keeper/access";
import { Loader } from "../../metadata";
import {
  CredentialKind,
  ImportDestinations,
  ImportOption,
  ImportResult,
  ImportResultError,
  ImportResultErrorKey,
  UpgradeImportType,
} from "../../models";
import { OpenedOnePasswordAccount } from "../../sdk";
import { openedOnePasswordAccount } from "../../sdk/testing/opened-onepassword-account";
import {
  DefaultImportStagingService,
  FileStepReturn,
  ImportDestinationServiceAbstraction,
  ImporterUpgradeCapabilities,
  ImportStagingServiceAbstraction,
  ImportUpgradeMetadataServiceAbstraction,
  ImportUpgradeServiceAbstraction,
} from "../../services";
import { ImportErrorDialogComponent, ImportSkippedItemsDialogComponent } from "../dialog";
import {
  DialogImportOutcomePresenter,
  ImportConfirmationDialogComponent,
  ImportOutcomePresenter,
} from "../import-confirmation";
import { LastPassDirectImportService } from "../lastpass/lastpass-direct-import.service";

import { KeeperDirectImportUpgradeService } from "./direct/keeper/keeper-direct-import-upgrade.service";
import { LastPassAuthSession } from "./direct/lastpass/lastpass-auth-session";
import { ImportControlsComponent } from "./import-controls.component";

// The start of a KeePass database: the signature the step checks before the SDK is asked.
const kdbxHeader = () => new Uint8Array([0x03, 0xd9, 0xa2, 0x9a, 0x67, 0xfb, 0x4b, 0xb5]).buffer;

describe("ImportControlsComponent", () => {
  let fixture: ComponentFixture<ImportControlsComponent>;
  let importService: MockProxy<ImportUpgradeServiceAbstraction>;
  let importMetadataService: MockProxy<ImportUpgradeMetadataServiceAbstraction>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let logService: MockProxy<LogService>;
  let liveAnnouncer: MockProxy<LiveAnnouncer>;
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let policyService: MockProxy<PolicyService>;
  let accountService: MockProxy<AccountService>;
  let syncService: MockProxy<SyncService>;
  let keeperDirectImportService: MockProxy<KeeperDirectImportUpgradeService>;
  let lastPassDirectImportService: MockProxy<LastPassDirectImportService>;
  let destinationService: MockProxy<ImportDestinationServiceAbstraction>;
  let stagingService: DefaultImportStagingService;

  const noStep: ImportDestinations = { options: [], hasStep: false };
  // Assigned after mock(): a property passed to mock() is wrapped and its subscribe goes silent.
  const destinationsEmitting = (destinations: ImportDestinations) =>
    Object.assign(mock<ImportDestinationServiceAbstraction>(), {
      destinations$: of(destinations),
    });

  const component = () => fixture.componentInstance as any;
  const byId = (id: string) => fixture.debugElement.query(By.css(`#${id}`));
  // jsdom's FileReader callback isn't tracked by Zone, so fixture.whenStable() won't wait for it.
  // Polls the actual condition (filePasswordCheckPending() leaving "pending") and returns as soon
  // as it settles, instead of racing a fixed-duration wait against variable scheduling.
  const flushFileRead = async () => {
    for (let i = 0; i < 40; i++) {
      if (!(component().filePasswordCheckPending() as boolean)) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
      fixture.detectChanges();
    }
    throw new Error("flushFileRead: filePasswordCheckPending() never settled after 40 polls");
  };

  const baseProviders = () => [
    { provide: ImportUpgradeServiceAbstraction, useValue: importService },
    { provide: ImportUpgradeMetadataServiceAbstraction, useValue: importMetadataService },
    { provide: ImportDestinationServiceAbstraction, useValue: destinationService },
    { provide: ImportStagingServiceAbstraction, useValue: stagingService },
    { provide: PlatformUtilsService, useValue: platformUtilsService },
    { provide: I18nService, useValue: mock<I18nService>({ t: (key: string) => key }) },
    { provide: LogService, useValue: logService },
    { provide: LiveAnnouncer, useValue: liveAnnouncer },
    { provide: DialogService, useValue: dialogService },
    { provide: ImportOutcomePresenter, useClass: DialogImportOutcomePresenter },
    { provide: ToastService, useValue: toastService },
    { provide: PolicyService, useValue: policyService },
    { provide: AccountService, useValue: accountService },
    { provide: SyncService, useValue: syncService },
    { provide: KeeperDirectImportUpgradeService, useValue: keeperDirectImportService },
    { provide: LastPassDirectImportService, useValue: lastPassDirectImportService },
    {
      provide: AbstractThemingService,
      useValue: { theme$: of(ThemeTypes.Light) } as Partial<AbstractThemingService>,
    },
  ];

  const setup = async (importType: UpgradeImportType, clientType: ClientType) => {
    platformUtilsService.getClientType.mockReturnValue(clientType);

    await TestBed.configureTestingModule({
      imports: [ImportControlsComponent],
      providers: baseProviders(),
    }).compileComponents();

    fixture = TestBed.createComponent(ImportControlsComponent);
    fixture.componentRef.setInput("importType", importType);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(() => {
    logService = mock<LogService>();
    liveAnnouncer = mock<LiveAnnouncer>();
    importMetadataService = mock<ImportUpgradeMetadataServiceAbstraction>();
    importMetadataService.init.mockResolvedValue(undefined);
    importMetadataService.metadata$.mockReturnValue(
      of<ImporterUpgradeCapabilities>({ type: "chromecsv", loaders: [Loader.file] }),
    );
    // Default to an empty (but successful) profile list — otherwise the auto-mock returns
    // undefined, which defer() rejects, silently routing every test that never touches chromium
    // profiles directly through the error branch instead of an empty-success one.
    importMetadataService.getAvailableProfiles.mockResolvedValue([]);
    platformUtilsService = mock<PlatformUtilsService>();

    dialogService = mock<DialogService>();
    // Defaults dialog.closed to a resolved emission so unrelated tests don't hang.
    dialogService.open.mockReturnValue({ closed: of(undefined) } as any);
    toastService = mock<ToastService>();
    policyService = mock<PolicyService>();
    policyService.policyAppliesToUser$.mockReturnValue(of(false));
    accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "test-user-id" } as unknown as Account);
    syncService = mock<SyncService>();
    syncService.fullSync.mockResolvedValue(true);
    keeperDirectImportService = mock<KeeperDirectImportUpgradeService>();
    lastPassDirectImportService = mock<LastPassDirectImportService>();
    destinationService = destinationsEmitting(noStep);
    stagingService = new DefaultImportStagingService();

    const options: Record<string, ImportOption> = {
      keeper: buildOption({
        id: "keeper",
        name: "Keeper",
        hasDirectImporter: true,
        acceptedFileTypes: ["csv", "json"],
        pasteFormats: ["csv", "json"],
        instructionLink: "https://bitwarden.com/help/import-from-keeper/",
      }),
      keepercsv: buildOption({
        id: "keepercsv",
        name: "Keeper (csv)",
        acceptedFileTypes: ["csv"],
        pasteFormats: ["csv"],
      }),
      keeperjson: buildOption({
        id: "keeperjson",
        name: "Keeper (json)",
        acceptedFileTypes: ["json"],
        pasteFormats: ["json"],
      }),
      lastpasscsv: buildOption({
        id: "lastpasscsv",
        name: "LastPass",
        hasDirectImporter: true,
        acceptedFileTypes: ["csv", "html"],
        pasteFormats: ["csv"],
      }),
      chromecsv: buildOption({
        id: "chromecsv",
        name: "Chrome",
        isBrowser: true,
        hasDirectImporter: true,
        loaders: [Loader.file],
      }),
      dashlane: buildOption({
        id: "dashlane",
        name: "Dashlane",
        acceptedFileTypes: ["csv", "json"],
        pasteFormats: ["csv", "json"],
        instructionKey: "importDashlaneCsvInstructions",
      }),
      dashlanecsv: buildOption({
        id: "dashlanecsv",
        name: "Dashlane (csv)",
        instructionKey: "importDashlaneCsvInstructions",
      }),
      dashlanejson: buildOption({
        id: "dashlanejson",
        name: "Dashlane (json)",
        acceptedFileTypes: ["json"],
        pasteFormats: ["json"],
        instructionKey: "importDashlaneJsonInstructions",
      }),
      "1password": buildOption({
        id: "1password",
        name: "1Password",
        acceptedFileTypes: ["1pux", "json", "1pif", "csv"],
        pasteFormats: ["json", "1pif", "csv"],
      }),
      "1password1pux": buildOption({
        id: "1password1pux",
        name: "1Password (1pux/json)",
        acceptedFileTypes: ["1pux", "json"],
        pasteFormats: ["json"],
      }),
      "1password1pif": buildOption({
        id: "1password1pif",
        name: "1Password (1pif)",
        acceptedFileTypes: ["1pif"],
        pasteFormats: ["1pif"],
      }),
      "1passwordwincsv": buildOption({
        id: "1passwordwincsv",
        name: "1Password 6 and 7 Windows .csv",
        acceptedFileTypes: ["csv"],
        pasteFormats: ["csv"],
      }),
      "1passwordmaccsv": buildOption({
        id: "1passwordmaccsv",
        name: "1Password 6 and 7 Mac .csv",
        acceptedFileTypes: ["csv"],
        pasteFormats: ["csv"],
      }),
      keepass: buildOption({
        id: "keepass",
        name: "KeePass",
        acceptedFileTypes: ["kdbx", "xml", "csv"],
        pasteFormats: ["xml", "csv"],
      }),
      keepass2xml: buildOption({
        id: "keepass2xml",
        name: "KeePass 2 (xml)",
        acceptedFileTypes: ["xml"],
        pasteFormats: ["xml"],
      }),
      keepasskdbx: buildOption({
        id: "keepasskdbx",
        name: "KeePass (kdbx)",
        acceptedFileTypes: ["kdbx"],
        pasteFormats: [],
        sdk: { fileTypes: ["kdbx"], credentialKind: CredentialKind.passwordWithKeyFile },
      }),
      keepassxcsv: buildOption({
        id: "keepassxcsv",
        name: "KeePassX (csv)",
        acceptedFileTypes: ["csv"],
        pasteFormats: ["csv"],
      }),
      bravecsv: buildOption({
        id: "bravecsv",
        name: "Brave",
        isBrowser: true,
        hasDirectImporter: true,
        instructionKey: "importChromiumAliasPreamble",
        instructionLink: "https://bitwarden.com/help/import-from-chrome/",
      }),
      delinea: buildOption({
        id: "delinea",
        name: "Delinea",
        acceptedFileTypes: ["xml", "csv"],
        pasteFormats: ["xml", "csv"],
      }),
      delineaxml: buildOption({
        id: "delineaxml",
        name: "Delinea (xml)",
        acceptedFileTypes: ["xml"],
        pasteFormats: ["xml"],
      }),
      delineacsv: buildOption({
        id: "delineacsv",
        name: "Delinea (csv)",
      }),
      bitwarden: buildOption({
        id: "bitwarden",
        name: "Bitwarden",
        acceptedFileTypes: ["json", "csv"],
        pasteFormats: ["json", "csv"],
      }),
      bitwardenjson: buildOption({
        id: "bitwardenjson",
        name: "Bitwarden (json)",
        acceptedFileTypes: ["json"],
        pasteFormats: ["json"],
      }),
      bitwardencsv: buildOption({
        id: "bitwardencsv",
        name: "Bitwarden (csv)",
        acceptedFileTypes: ["csv"],
        pasteFormats: ["csv"],
      }),
      gnomejson: buildOption({
        id: "gnomejson",
        name: "GNOME/Seahorse (json)",
        acceptedFileTypes: ["json"],
        pasteFormats: ["json"],
      }),
      zohovaultcsv: buildOption({ id: "zohovaultcsv", name: "Zoho Vault (csv)" }),
    };
    importService = mock<ImportUpgradeServiceAbstraction>();
    importService.getImportOption.mockImplementation((id) => options[id]);
  });

  function buildOption(overrides: Partial<ImportOption> & { id: string }): ImportOption {
    return {
      name: overrides.id,
      featuredImporter: false,
      isBrowser: false,
      acceptedFileTypes: ["csv"],
      pasteFormats: ["csv"],
      hasDirectImporter: false,
      loaders: [Loader.file],
      ...overrides,
    };
  }

  describe("default mode selection", () => {
    it("defaults to direct for a vendor-direct importer on Desktop", async () => {
      await setup("keeper", ClientType.Desktop);
      expect(component().primaryMode()).toBe("direct");
    });

    it("defaults to direct for a vendor-direct importer on Browser", async () => {
      await setup("lastpasscsv", ClientType.Browser);
      expect(component().primaryMode()).toBe("direct");
    });

    it("never defaults to direct on Web, even when hasDirectImporter is true", async () => {
      await setup("keeper", ClientType.Web);
      expect(component().primaryMode()).toBe("manual");
    });

    it("defaults to chromium for a browser vendor once Loader.chromium is available", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      await setup("chromecsv", ClientType.Desktop);
      expect(component().primaryMode()).toBe("chromium");
    });

    it("falls back to manual for a browser vendor with no chromium loader available", async () => {
      await setup("chromecsv", ClientType.Desktop);
      expect(component().primaryMode()).toBe("manual");
    });

    it("only reflects chromium availability once init() actually resolves, not before", async () => {
      let initResolved = false;
      let resolveInit!: () => void;
      importMetadataService.init.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveInit = () => {
            initResolved = true;
            resolve();
          };
        }),
      );
      importMetadataService.metadata$.mockImplementation(() =>
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: initResolved ? [Loader.file, Loader.chromium] : [Loader.file],
        }),
      );
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

      await TestBed.configureTestingModule({
        imports: [ImportControlsComponent],
        providers: baseProviders(),
      }).compileComponents();
      fixture = TestBed.createComponent(ImportControlsComponent);
      fixture.componentRef.setInput("importType", "chromecsv");
      fixture.detectChanges();

      expect(component().primaryMode()).toBe("manual");
      expect(byId("importer-controls_radio_file")).toBeFalsy();
      expect(fixture.debugElement.query(By.css("bit-spinner"))).toBeTruthy();
      expect(
        byId("importer-controls_button_continue").nativeElement.getAttribute("aria-disabled"),
      ).toBe("true");
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);
      await component().submit();
      expect(continueSpy).not.toHaveBeenCalled();

      resolveInit();
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component().primaryMode()).toBe("chromium");
      expect(fixture.debugElement.query(By.css("bit-spinner"))).toBeFalsy();
      expect(byId("importer-controls_select_profile")).toBeTruthy();
      expect(
        byId("importer-controls_button_continue").nativeElement.getAttribute("aria-disabled"),
      ).not.toBe("true");
    });

    it("defaults to manual for a vendor with no direct importer at all", async () => {
      await setup("dashlane", ClientType.Desktop);
      expect(component().primaryMode()).toBe("manual");
    });
  });

  describe("chromium profiles", () => {
    it("populates the profile select with the real browser profiles once chromium mode resolves", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      importMetadataService.getAvailableProfiles.mockResolvedValue([
        { id: "Default", name: "Default" },
        { id: "Profile 1", name: "Work" },
      ]);
      await setup("chromecsv", ClientType.Desktop);
      await fixture.whenStable();
      fixture.detectChanges();

      expect(importMetadataService.getAvailableProfiles).toHaveBeenCalledWith("chromecsv");
      expect(component().profiles()).toEqual([
        { id: "Default", name: "Default" },
        { id: "Profile 1", name: "Work" },
      ]);
      expect(component().profilesPending()).toBe(false);
      expect(byId("importer-controls_select_profile")).toBeTruthy();
    });

    it("renders the Chrome view per the desktop spec: 4px title gap, no callout period, capped select with its own placeholder, subtle manual-import button", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "bravecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      importMetadataService.getAvailableProfiles.mockResolvedValue([
        { id: "Default", name: "Default" },
      ]);
      await setup("bravecsv", ClientType.Desktop);
      await fixture.whenStable();
      fixture.detectChanges();

      const root: HTMLElement = fixture.nativeElement;
      expect(root.querySelector("h2")?.classList).toContain("tw-mb-1");
      const callout = root.querySelector("bit-callout");
      expect(callout).toBeTruthy();
      expect(callout?.textContent?.trim().endsWith(".")).toBe(false);
      expect(root.querySelector("bit-form-field")?.classList).toContain("tw-max-w-md");
      expect(root.querySelector("bit-select")?.textContent).toContain("selectProfile");
      expect(
        byId("importer-controls_button_import-manually-instead").nativeElement.getAttribute(
          "buttonType",
        ),
      ).toBe("subtleGhost");
    });

    it("does not fetch profiles for a vendor that never resolves to chromium mode", async () => {
      await setup("keeper", ClientType.Desktop);

      expect(importMetadataService.getAvailableProfiles).not.toHaveBeenCalled();
      expect(component().profiles()).toEqual([]);
    });

    it("clears profiles when the vendor changes away from chromium mode", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      importMetadataService.getAvailableProfiles.mockResolvedValue([
        { id: "Default", name: "Default" },
      ]);
      await setup("chromecsv", ClientType.Desktop);
      expect(component().profiles().length).toBe(1);

      fixture.componentRef.setInput("importType", "dashlane");
      fixture.detectChanges();
      await fixture.whenStable();

      expect(component().profiles()).toEqual([]);
    });

    it('refetches when switching between two different chromium vendors, even though both resolve to "chromium" mode', async () => {
      importMetadataService.metadata$.mockImplementation((type$) =>
        type$.pipe(map((type) => ({ type, loaders: [Loader.file, Loader.chromium] }))),
      );
      importMetadataService.getAvailableProfiles.mockImplementation((type) =>
        Promise.resolve([{ id: type, name: type }]),
      );
      await setup("chromecsv", ClientType.Desktop);
      expect(component().profiles()).toEqual([{ id: "chromecsv", name: "chromecsv" }]);
      component().formGroup.controls.profile.setValue("chromecsv");
      fixture.detectChanges();

      fixture.componentRef.setInput("importType", "bravecsv");
      fixture.detectChanges();
      await fixture.whenStable();

      expect(component().primaryMode()).toBe("chromium");
      expect(importMetadataService.getAvailableProfiles).toHaveBeenCalledWith("bravecsv");
      expect(component().profiles()).toEqual([{ id: "bravecsv", name: "bravecsv" }]);
      // A profile id selected for Chrome must not survive into Brave's freshly-fetched list.
      expect(component().formGroup.controls.profile.value).toBe("");
    });

    it("falls back to an empty list when getAvailableProfiles rejects (e.g. browser access denied), but does not fail silently", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      importMetadataService.getAvailableProfiles.mockRejectedValue(
        new Error("browserAccessDenied"),
      );

      await setup("chromecsv", ClientType.Desktop);
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component().profiles()).toEqual([]);
      expect(component().profilesError()).toBe("browserAccessDenied");
      expect(logService.error).toHaveBeenCalledWith(
        "Error loading chromium profiles:",
        expect.any(Error),
      );
      const callout = byId("importer-controls_callout_profiles-error");
      expect(callout.nativeElement.textContent).toContain("browserAccessDenied");
      expect(liveAnnouncer.announce).toHaveBeenCalledWith("browserAccessDenied", "assertive");
    });

    it("surfaces an error when the fetch succeeds but returns no profiles at all, instead of leaving an unfillable required select", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      importMetadataService.getAvailableProfiles.mockResolvedValue([]);

      await setup("chromecsv", ClientType.Desktop);
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component().profiles()).toEqual([]);
      expect(component().profilesError()).toBe("noBrowserProfilesFound");
      expect(logService.error).not.toHaveBeenCalled();
      const callout = byId("importer-controls_callout_profiles-error");
      expect(callout.nativeElement.textContent).toContain("noBrowserProfilesFound");
      expect(liveAnnouncer.announce).toHaveBeenCalledWith("noBrowserProfilesFound", "assertive");
    });

    it("clears the selected profile after a chromium -> manual -> chromium toggle round trip", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      importMetadataService.getAvailableProfiles.mockResolvedValue([
        { id: "Default", name: "Default" },
      ]);
      await setup("chromecsv", ClientType.Desktop);
      component().formGroup.controls.profile.setValue("Default");
      component().formGroup.controls.profile.markAsTouched();
      fixture.detectChanges();

      component().toggleToManual();
      fixture.detectChanges();
      component().toggleToAlternate();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component().primaryMode()).toBe("chromium");
      expect(component().formGroup.controls.profile.value).toBe("");
      expect(component().formGroup.controls.profile.touched).toBe(false);
    });

    it("shows the loading spinner and disables Continue while profiles are still resolving", async () => {
      let resolveProfiles!: (profiles: { id: string; name: string }[]) => void;
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      importMetadataService.getAvailableProfiles.mockReturnValue(
        new Promise((resolve) => {
          resolveProfiles = resolve;
        }),
      );
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

      await TestBed.configureTestingModule({
        imports: [ImportControlsComponent],
        providers: baseProviders(),
      }).compileComponents();
      fixture = TestBed.createComponent(ImportControlsComponent);
      fixture.componentRef.setInput("importType", "chromecsv");
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component().primaryMode()).toBe("chromium");
      expect(component().profilesPending()).toBe(true);
      expect(fixture.debugElement.query(By.css("bit-spinner"))).toBeTruthy();
      expect(byId("importer-controls_select_profile")).toBeFalsy();
      expect(
        byId("importer-controls_button_continue").nativeElement.getAttribute("aria-disabled"),
      ).toBe("true");

      resolveProfiles([{ id: "Default", name: "Default" }]);
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component().profilesPending()).toBe(false);
      expect(fixture.debugElement.query(By.css("bit-spinner"))).toBeFalsy();
      expect(byId("importer-controls_select_profile")).toBeTruthy();
      expect(
        byId("importer-controls_button_continue").nativeElement.getAttribute("aria-disabled"),
      ).not.toBe("true");
    });
  });

  describe("footer toggle", () => {
    it("has an alternate to toggle to when a direct importer exists", async () => {
      await setup("keeper", ClientType.Desktop);
      expect(component().hasAlternate()).toBe(true);
    });

    it("has no alternate for a file-only vendor", async () => {
      await setup("dashlane", ClientType.Desktop);
      expect(component().hasAlternate()).toBe(false);
    });

    it("toggles to manual and back to the vendor's default", async () => {
      await setup("keeper", ClientType.Desktop);
      expect(component().primaryMode()).toBe("direct");

      component().toggleToManual();
      expect(component().primaryMode()).toBe("manual");

      component().toggleToAlternate();
      expect(component().primaryMode()).toBe("direct");
    });

    it("still submits after a manual-then-back-to-direct toggle round trip, driven by real clicks", async () => {
      await setup("keeper", ClientType.Desktop);

      byId("importer-controls_button_import-manually-instead").nativeElement.click();
      fixture.detectChanges();
      byId("importer-controls_button_directly-import-instead").nativeElement.click();
      fixture.detectChanges();

      expect(component().primaryMode()).toBe("direct");
      expect(
        byId("importer-controls_button_continue").nativeElement.getAttribute("aria-disabled"),
      ).not.toBe("true");
      expect(
        byId("importer-controls_button_back").nativeElement.getAttribute("aria-disabled"),
      ).not.toBe("true");

      byId("importer-controls_button_continue").nativeElement.click();
      fixture.detectChanges();

      expect(component().directStep()).toBe("credentials");
    });

    it("renders the correct button text for each direction, driven by real clicks — not just the internal signal", async () => {
      await setup("keeper", ClientType.Desktop);
      fixture.detectChanges();
      let manualLink = byId("importer-controls_button_import-manually-instead");
      expect(manualLink).toBeTruthy();
      expect(byId("importer-controls_button_directly-import-instead")).toBeFalsy();

      manualLink.nativeElement.click();
      fixture.detectChanges();

      expect(byId("importer-controls_button_import-manually-instead")).toBeFalsy();
      const directLink = byId("importer-controls_button_directly-import-instead");
      expect(directLink).toBeTruthy();

      directLink.nativeElement.click();
      fixture.detectChanges();

      manualLink = byId("importer-controls_button_import-manually-instead");
      expect(manualLink).toBeTruthy();
    });
  });

  describe("direct step progression", () => {
    it("starts on the intro sub-step and advances to credentials when the Continue button is clicked", async () => {
      await setup("keeper", ClientType.Desktop);
      expect(component().directStep()).toBe("intro");
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);
      byId("importer-controls_button_continue").nativeElement.click();
      fixture.detectChanges();

      expect(component().directStep()).toBe("credentials");
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("enables the Keeper email field only once the credentials sub-step is reached", async () => {
      await setup("keeper", ClientType.Desktop);
      expect(component().formGroup.controls.keeperEmail.disabled).toBe(true);

      component().continueFromIntro();
      fixture.detectChanges();

      expect(component().formGroup.controls.keeperEmail.disabled).toBe(false);
      expect(component().formGroup.controls.lastPassEmail.disabled).toBe(true);
    });

    it("does not show a stale required error immediately upon re-entering the credentials step", async () => {
      // touched survives disable/enable, so a stale error would else flash on re-entry.
      await setup("keeper", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      await component().submit();
      expect(component().formGroup.controls.keeperEmail.touched).toBe(true);
      expect(component().formGroup.controls.keeperEmail.invalid).toBe(true);

      component().toggleToManual();
      component().toggleToAlternate();
      fixture.detectChanges();
      component().continueFromIntro();
      fixture.detectChanges();

      expect(component().formGroup.controls.keeperEmail.touched).toBe(false);
    });

    it("enables the LastPass email field, not Keeper's, for lastpasscsv", async () => {
      await setup("lastpasscsv", ClientType.Browser);
      component().continueFromIntro();
      fixture.detectChanges();

      expect(component().formGroup.controls.lastPassEmail.disabled).toBe(false);
      expect(component().formGroup.controls.keeperEmail.disabled).toBe(true);
    });

    it("renders Keeper's region field, not LastPass's shared-folders checkbox, on the Keeper credentials screen", async () => {
      await setup("keeper", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();

      expect(byId("importer-controls_input_keeper-email")).toBeTruthy();
      expect(byId("importer-controls_select_keeper-region")).toBeTruthy();
      expect(byId("importer-controls_input_lastpass-email")).toBeFalsy();
      expect(byId("importer-controls_input_include-shared-folders")).toBeFalsy();
    });

    it("renders LastPass's shared-folders checkbox, not Keeper's region field, on the LastPass credentials screen", async () => {
      await setup("lastpasscsv", ClientType.Browser);
      component().continueFromIntro();
      fixture.detectChanges();

      expect(byId("importer-controls_input_lastpass-email")).toBeTruthy();
      expect(byId("importer-controls_input_include-shared-folders")).toBeTruthy();
      expect(byId("importer-controls_input_keeper-email")).toBeFalsy();
      expect(byId("importer-controls_select_keeper-region")).toBeFalsy();
    });
  });

  describe("vendor format grouping", () => {
    it("unions accepted file types across every sibling format", async () => {
      await setup("1password", ClientType.Web);
      expect(component().acceptedFileTypes()).toEqual(
        expect.arrayContaining(["1pux", "json", "1pif", "csv"]),
      );
    });

    it("lists Bitwarden's accepted types as .csv, .json, matching the acceptance criteria", async () => {
      await setup("bitwarden", ClientType.Web);
      expect(component().acceptedFileTypesHint()).toBe(".csv, .json");
    });

    it("prefixes each extension with a dot in the hint text, unlike the raw acceptedFileTypes", async () => {
      await setup("dashlane", ClientType.Web);
      expect(component().acceptedFileTypesHint()).toBe(".csv, .json");

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      expect(component().pasteFormatsHint()).toBe(".csv, .json");
    });

    // A user pick marks the control dirty (the select's view-to-model change); setValue() alone
    // is how the component seeds its default, so tests mark dirty to simulate a real pick.
    const pickFormat = (id: UpgradeImportType) => {
      component().formGroup.controls.formatChoice.setValue(id);
      component().formGroup.controls.formatChoice.markAsDirty();
      fixture.detectChanges();
    };

    it("narrows the hint to the seeded default for a format dropdown vendor (KeePass)", async () => {
      await setup("keepass", ClientType.Web);
      fixture.detectChanges();
      expect(component().acceptedFileTypesHint()).toBe(".kdbx");

      component().formGroup.controls.formatChoice.setValue("keepass2xml");
      fixture.detectChanges();
      expect(component().acceptedFileTypesHint()).toBe(".xml");
    });

    it("narrows the hint to the format the user picked from the dropdown (KeePass)", async () => {
      await setup("keepass", ClientType.Web);
      pickFormat("keepasskdbx");
      expect(component().acceptedFileTypesHint()).toBe(".kdbx");

      pickFormat("keepassxcsv");
      expect(component().acceptedFileTypesHint()).toBe(".csv");
    });

    it("advertises only .1pux for a 1Password upload and .json for paste, while the file input still accepts .json", async () => {
      await setup("1password", ClientType.Web);
      expect(component().acceptedFileTypesHint()).toBe(".1pux");
      expect(component().fileAccept()).toContain(".json");

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      expect(component().pasteFormatsHint()).toBe(".json");
    });

    it("keeps 1Password's hint on the selection when a file is chosen, and only a new pick changes it", async () => {
      await setup("1password", ClientType.Web);
      fixture.detectChanges();
      expect(component().acceptedFileTypesHint()).toBe(".1pux");

      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      fixture.detectChanges();
      expect(component().acceptedFileTypesHint()).toBe(".1pux");

      pickFormat("1passwordmaccsv");
      expect(component().acceptedFileTypesHint()).toBe(".csv");
    });

    it("narrows the paste hint to the seeded default, then to the picked format's pasteFormats", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      // kdbx can't be pasted, so the seed skips it.
      expect(component().pasteFormatsHint()).toBe(".xml");

      pickFormat("keepassxcsv");
      expect(component().pasteFormatsHint()).toBe(".csv");
    });

    it("keeps the selection when the method changes, if the new method can offer it", async () => {
      await setup("keepass", ClientType.Web);
      pickFormat("keepassxcsv");
      expect(component().acceptedFileTypesHint()).toBe(".csv");

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      expect(component().formGroup.controls.formatChoice.value).toBe("keepassxcsv");
      expect(component().pasteFormatsHint()).toBe(".csv");
    });

    it("re-seeds a pasteable default when the method changes and the selection can't be pasted (kdbx)", async () => {
      await setup("keepass", ClientType.Web);
      pickFormat("keepasskdbx");

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      expect(component().formGroup.controls.formatChoice.value).toBe("keepass2xml");
      expect(component().pasteFormatsHint()).toBe(".xml");
    });

    it("restores a kdbx selection and its credentials after a file, paste, file round trip (KeePass)", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "vault.kdbx" } as File);
      fixture.detectChanges();
      expect(component().resolvedFormat()).toBe("keepasskdbx");

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      expect(component().formGroup.controls.formatChoice.value).toBe("keepass2xml");

      component().formGroup.controls.method.setValue("file");
      fixture.detectChanges();

      expect(component().formGroup.controls.formatChoice.value).toBe("keepasskdbx");
      expect(component().resolvedFormat()).toBe("keepasskdbx");
      expect(component().needsKdbxCredentials()).toBe(true);
    });

    it("does not carry a remembered selection from one vendor to the next", async () => {
      await setup("keepass", ClientType.Web);
      pickFormat("keepassxcsv");
      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      component().formGroup.controls.method.setValue("file");
      fixture.detectChanges();

      fixture.componentRef.setInput("importType", "1password");
      fixture.detectChanges();
      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      component().formGroup.controls.method.setValue("file");
      fixture.detectChanges();

      expect(component().formGroup.controls.formatChoice.value).toBe("1password1pux");
    });

    it("keeps the selection and hint when a different file replaces the chosen one", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      pickFormat("1passwordmaccsv");
      expect(component().acceptedFileTypesHint()).toBe(".csv");

      component().formGroup.controls.file.setValue({ name: "other.csv" } as File);
      fixture.detectChanges();
      expect(component().formGroup.controls.formatChoice.value).toBe("1passwordmaccsv");
      expect(component().acceptedFileTypesHint()).toBe(".csv");
    });

    it("keeps fileAccept() as the full union for a vendor with no format dropdown", async () => {
      await setup("dashlane", ClientType.Web);
      expect(component().fileAccept()).toBe(".csv,.json");
    });

    it("makes fileAccept() follow the selected format for a vendor with a format dropdown (KeePass), like the hint", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.formatChoice.setValue("keepasskdbx");
      fixture.detectChanges();
      expect(component().fileAccept()).toBe(".kdbx");

      component().formGroup.controls.formatChoice.setValue("keepass2xml");
      fixture.detectChanges();
      expect(component().fileAccept()).toBe(".xml");

      component().formGroup.controls.formatChoice.setValue("keepassxcsv");
      fixture.detectChanges();
      expect(component().fileAccept()).toBe(".csv");
    });

    it("makes fileAccept() follow 1Password's selection, unchanged by choosing a file", async () => {
      await setup("1password", ClientType.Web);
      fixture.detectChanges();
      // The .1pux format also accepts a plain .json export.
      expect(component().fileAccept()).toBe(".1pux,.json");

      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      fixture.detectChanges();
      expect(component().fileAccept()).toBe(".1pux,.json");

      component().formGroup.controls.formatChoice.setValue("1passwordmaccsv");
      fixture.detectChanges();
      expect(component().fileAccept()).toBe(".csv");
    });

    it("binds the method radio group's block input to true, so it actually renders stacked vertically", async () => {
      await setup("dashlane", ClientType.Web);
      const radioGroup = fixture.debugElement.query(By.css("bit-radio-group"));

      expect((radioGroup.componentInstance as { block: () => boolean }).block()).toBe(true);
    });

    it("applies the deep-selector margin override to the file-upload element", async () => {
      await setup("dashlane", ClientType.Web);
      const fileUpload = fixture.nativeElement.querySelector("bit-file-upload");

      expect(fileUpload.className).toContain("[&_bit-form-field]:!tw-mb-0");
    });

    it("renders formatChoice as a dropdown, labeled with the vendor name, not a radio group", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      fixture.detectChanges();

      expect(byId("importer-controls_select_format-choice")).toBeTruthy();
      expect(fixture.nativeElement.textContent).toContain("importVendorFileType");
      expect(fixture.debugElement.queryAll(By.css("bit-radio-group")).length).toBe(1); // method only
    });

    it("labels an unambiguous always-prompt format with a bare extension, not the full descriptive name", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.kdbx" } as File);
      fixture.detectChanges();

      expect(component().needsFormatDisambiguation()).toBe(false);
      const [candidate] = component().formatChoiceOptions();
      expect(candidate.id).toBe("keepasskdbx");
      expect(component().formatChoiceLabel(candidate)).toBe(".kdbx");
    });

    it("lists every format with the same labels before and after a csv upload (Windows vs. Mac csv keep their full names)", async () => {
      await setup("1password", ClientType.Web);
      const labels = () =>
        component()
          .formatChoiceOptions()
          .map((candidate: ImportOption) => component().formatChoiceLabel(candidate));
      fixture.detectChanges();
      const before = labels();

      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      fixture.detectChanges();

      expect(labels()).toEqual(before);
      expect(labels()).toEqual([
        ".1pux/.json",
        ".1pif",
        "1Password 6 and 7 Mac .csv",
        "1Password 6 and 7 Windows .csv",
      ]);
    });

    it("falls back to the full descriptive label for a shared extension even outside a disambiguation prompt (1Password's wincsv/maccsv, before any file narrows the list)", async () => {
      await setup("1password", ClientType.Web);
      fixture.detectChanges();

      expect(component().needsFormatDisambiguation()).toBe(false);
      const labels = component()
        .formatChoiceOptions()
        .map((candidate: ImportOption) => component().formatChoiceLabel(candidate));
      expect(labels).toEqual([
        ".1pux/.json",
        ".1pif",
        "1Password 6 and 7 Mac .csv",
        "1Password 6 and 7 Windows .csv",
      ]);
    });

    it("keeps the .1pux/.json label for 1password1pux even once a real .json file resolves it", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.json" } as File);
      fixture.detectChanges();

      expect(component().resolvedFormat()).toBe("1password1pux");
      const [candidate] = component().formatChoiceOptions();
      expect(candidate.id).toBe("1password1pux");
      expect(component().formatChoiceLabel(candidate)).toBe(".1pux/.json");
    });

    it("keeps a pre-file dropdown pick when it's still valid for the first file chosen, instead of discarding it", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.formatChoice.setValue("1passwordmaccsv");
      fixture.detectChanges();

      // wincsv/maccsv both accept .csv, so this genuinely collides.
      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      fixture.detectChanges();

      expect(component().needsFormatDisambiguation()).toBe(true);
      expect(component().formGroup.controls.formatChoice.value).toBe("1passwordmaccsv");
      expect(component().resolvedFormat()).toBe("1passwordmaccsv");
    });

    it("keeps the selection across a SECOND file with the same extension", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "first.csv" } as File);
      fixture.detectChanges();
      component().formGroup.controls.formatChoice.setValue("1passwordmaccsv");
      fixture.detectChanges();

      component().formGroup.controls.file.setValue({ name: "second.csv" } as File);
      fixture.detectChanges();

      expect(component().formGroup.controls.formatChoice.value).toBe("1passwordmaccsv");
      expect(component().resolvedFormat()).toBe("1passwordmaccsv");
    });

    it("keeps the seeded default through the first file, and the selection decides the format, not the extension", async () => {
      await setup("1password", ClientType.Web);
      fixture.detectChanges();
      expect(component().formGroup.controls.formatChoice.value).toBe("1password1pux");

      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      fixture.detectChanges();

      expect(component().formGroup.controls.formatChoice.value).toBe("1password1pux");
      expect(component().resolvedFormat()).toBe("1password1pux");
    });

    it("falls back to the candidate's name if it declares no accepted file type (file mode) or paste format (paste mode)", async () => {
      // Not reachable with real data today (every entry declares at least one of each) — guards
      // against a future entry that omits one, rather than rendering a bare ".undefined" label.
      await setup("dashlane", ClientType.Web);
      const noFileType = buildOption({ id: "no-file-type", acceptedFileTypes: [] });
      const noPasteFormat = buildOption({ id: "no-paste-format", pasteFormats: [] });

      expect(component().formatChoiceLabel(noFileType)).toBe(noFileType.name);

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      expect(component().formatChoiceLabel(noPasteFormat)).toBe(noPasteFormat.name);
    });

    it("labels by pasteFormats in paste mode, not acceptedFileTypes — there's no file extension to show", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();

      // 1password1pux keeps its .1pux/.json label in paste mode too, despite pasteFormats ["json"].
      const labels = component()
        .formatChoiceOptions()
        .map((candidate: ImportOption) => component().formatChoiceLabel(candidate));
      expect(labels).toEqual([
        ".1pux/.json",
        ".1pif",
        "1Password 6 and 7 Mac .csv",
        "1Password 6 and 7 Windows .csv",
      ]);
    });

    it("does not need disambiguation for a vendor with no extension collision", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      fixture.detectChanges();

      expect(component().needsFormatDisambiguation()).toBe(false);
      expect(component().resolvedFormat()).toBe("dashlanecsv");
    });

    it("never renders the format dropdown for an ordinary vendor, with or without a file chosen", async () => {
      await setup("dashlane", ClientType.Web);
      fixture.detectChanges();

      expect(component().showFormatChoice()).toBe(false);
      expect(byId("importer-controls_select_format-choice")).toBeFalsy();

      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      fixture.detectChanges();

      expect(component().showFormatChoice()).toBe(false);
      expect(byId("importer-controls_select_format-choice")).toBeFalsy();
    });

    it("shows the resolved sibling format's own instructions once one resolves, not the vendor default", async () => {
      await setup("dashlane", ClientType.Web);
      expect(component().activeInstructions().instructionKey).toBe("importDashlaneCsvInstructions");

      component().formGroup.controls.file.setValue({ name: "export.json" } as File);
      fixture.detectChanges();

      expect(component().resolvedFormat()).toBe("dashlanejson");
      expect(component().activeInstructions().instructionKey).toBe(
        "importDashlaneJsonInstructions",
      );
    });

    it("resolves Keeper's manual-mode file to a real parseable format, not the direct-import pseudo-format", async () => {
      await setup("keeper", ClientType.Web);
      component().toggleToManual();
      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      fixture.detectChanges();
      expect(component().resolvedFormat()).toBe("keepercsv");

      component().formGroup.controls.file.setValue({ name: "export.json" } as File);
      fixture.detectChanges();
      expect(component().resolvedFormat()).toBe("keeperjson");
    });

    it("keeps showing Keeper's help link once a file resolves, even though keepercsv/keeperjson have no instructions of their own", async () => {
      await setup("keeper", ClientType.Web);
      expect(component().activeInstructions().instructionLink).toBeTruthy();

      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      fixture.detectChanges();

      expect(component().resolvedFormat()).toBe("keepercsv");
      expect(component().activeInstructions().instructionLink).toBeTruthy();
    });

    it("resolves 1Password's csv file to whichever csv format is selected, and leaves the dropdown's items alone", async () => {
      await setup("1password", ClientType.Web);
      const itemIds = () =>
        component()
          .formatChoiceItems()
          .map((item: { id: string }) => item.id);
      fixture.detectChanges();
      const itemsBefore = itemIds();

      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      component().formGroup.controls.formatChoice.setValue("1passwordmaccsv");
      fixture.detectChanges();

      expect(
        component()
          .candidateFormats()
          .map((option: ImportOption) => option.id),
      ).toEqual(["1passwordmaccsv", "1passwordwincsv"]);
      expect(itemIds()).toEqual(itemsBefore);
      expect(itemIds()).toEqual([
        "1password1pux",
        "1password1pif",
        "1passwordmaccsv",
        "1passwordwincsv",
      ]);
      expect(component().resolvedFormat()).toBe("1passwordmaccsv");

      component().formGroup.controls.formatChoice.setValue("1passwordwincsv");
      fixture.detectChanges();

      expect(component().resolvedFormat()).toBe("1passwordwincsv");
    });

    it("lets the selection, not the file's extension, decide the format (.1pif file with .1pux selected)", async () => {
      await setup("1password", ClientType.Web);

      component().formGroup.controls.file.setValue({ name: "export.1pux" } as File);
      fixture.detectChanges();
      expect(component().resolvedFormat()).toBe("1password1pux");

      component().formGroup.controls.file.setValue({ name: "export.1pif" } as File);
      fixture.detectChanges();
      expect(component().resolvedFormat()).toBe("1password1pux");

      component().formGroup.controls.formatChoice.setValue("1password1pif");
      fixture.detectChanges();
      expect(component().resolvedFormat()).toBe("1password1pif");
    });

    it("keeps the dropdown's items identical after a file of every extension is chosen (KeePass)", async () => {
      await setup("keepass", ClientType.Web);
      const itemIds = () =>
        component()
          .formatChoiceItems()
          .map((item: { id: string }) => item.id);
      fixture.detectChanges();
      const before = itemIds();
      expect(before).toEqual(["keepasskdbx", "keepass2xml", "keepassxcsv"]);

      for (const name of ["export.kdbx", "export.xml", "export.csv"]) {
        component().formGroup.controls.file.setValue({ name } as File);
        fixture.detectChanges();
        expect(itemIds()).toEqual(before);
      }
    });

    it("resolves an always-prompt vendor's dropdown pick before any file is chosen, instead of leaving it decorative", async () => {
      await setup("keepass", ClientType.Web);
      fixture.detectChanges();

      expect(component().candidateFormats()).toEqual([]);
      component().formGroup.controls.formatChoice.setValue("keepasskdbx");
      fixture.detectChanges();

      expect(component().resolvedFormat()).toBe("keepasskdbx");
      expect(component().needsKdbxCredentials()).toBe(true);
    });

    it("re-enables and re-seeds formatChoice after re-selecting a same-named file, instead of leaving it stuck blank", async () => {
      await setup("keepass", ClientType.Web);
      const firstFile = { name: "Database.kdbx" } as File;
      component().formGroup.controls.file.setValue(firstFile);
      fixture.detectChanges();
      expect(component().resolvedFormat()).toBe("keepasskdbx");

      // Distinct File object, identical name — exactly what re-picking the same file produces.
      const secondFile = { name: "Database.kdbx" } as File;
      component().formGroup.controls.file.setValue(secondFile);
      fixture.detectChanges();

      expect(
        component()
          .candidateFormats()
          .map((o: ImportOption) => o.id),
      ).toEqual(["keepasskdbx"]);
      expect(component().resolvedFormat()).toBe("keepasskdbx");
      expect(component().formGroup.controls.formatChoice.valid).toBe(true);
    });

    it("still reports unresolved for an always-prompt vendor once a file is chosen that matches no format, and leaves the dropdown alone", async () => {
      await setup("1password", ClientType.Web);
      fixture.detectChanges();
      const selectionBefore = component().formGroup.controls.formatChoice.value;

      component().formGroup.controls.file.setValue({ name: "export.pdf" } as File);
      fixture.detectChanges();

      expect(component().candidateFormats()).toEqual([]);
      expect(component().resolvedFormat()).toBeUndefined();
      expect(component().formGroup.controls.formatChoice.value).toBe(selectionBefore);
      expect(component().formGroup.controls.formatChoice.enabled).toBe(true);
      // The file field carries the inline error instead; the dropdown itself stays valid.
      expect(component().formGroup.controls.formatChoice.valid).toBe(true);
      expect(component().formGroup.controls.file.errors).toHaveProperty("fileTypeNotSupported");
      expect(byId("importer-controls_select_format-choice")).toBeTruthy();
    });

    it("blocks submit() with the inline unsupported-type error on the file field for an always-prompt vendor, not a spurious format error", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.pdf" } as File);
      // Choosing a file touches the field, which is what shows the error.
      component().formGroup.controls.file.markAsTouched();
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().submit();
      fixture.detectChanges();

      expect(component().continueBlocked()).toBe(true);
      expect(component().formGroup.controls.file.touched).toBe(true);
      expect(component().formGroup.controls.formatChoice.valid).toBe(true);
      expect(continueSpy).not.toHaveBeenCalled();
      expect(importService.import).not.toHaveBeenCalled();
      expect(fixture.nativeElement.textContent).toContain("fileTypeNotSupported");
    });

    describe("file type validation", () => {
      const spyOnTranslate = () => jest.spyOn(TestBed.inject(I18nService), "t");
      const fileErrors = () => component().formGroup.controls.file.errors;

      it("fills the message with the selected format's types, as a localized list (1Password .1pux selected)", async () => {
        await setup("1password", ClientType.Web);
        const t = spyOnTranslate();

        component().formGroup.controls.file.setValue({ name: "export.png" } as File);
        fixture.detectChanges();

        expect(fileErrors()).toHaveProperty("fileTypeNotSupported");
        // The hint advertises only .1pux for this format, so the message does too.
        expect(t).toHaveBeenCalledWith("fileTypeNotSupportedV2", ".1pux");
      });

      it("lists every type of the vendor when no format is selected (Dashlane has no dropdown)", async () => {
        await setup("dashlane", ClientType.Web);
        const t = spyOnTranslate();

        component().formGroup.controls.file.setValue({ name: "export.pdf" } as File);
        fixture.detectChanges();

        expect(t).toHaveBeenCalledWith("fileTypeNotSupportedV2", ".csv or .json");
      });

      it("lists the selected format's own types, joined with 'or' (KeePass xml)", async () => {
        await setup("keepass", ClientType.Web);
        component().formGroup.controls.formatChoice.setValue("keepass2xml");
        fixture.detectChanges();
        const t = spyOnTranslate();

        component().formGroup.controls.file.setValue({ name: "vault.kdbx" } as File);
        fixture.detectChanges();

        expect(t).toHaveBeenCalledWith("fileTypeNotSupportedV2", ".xml");
      });

      it("flags a file that belongs to a sibling format but not the selected one (1Password .1pif selected, csv chosen)", async () => {
        await setup("1password", ClientType.Web);
        component().formGroup.controls.formatChoice.setValue("1password1pif");
        fixture.detectChanges();

        component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
        fixture.detectChanges();

        expect(fileErrors()).toHaveProperty("fileTypeNotSupported");
        expect(component().formGroup.invalid).toBe(true);
      });

      it("re-checks the chosen file when the selection changes, in both directions (KeePass)", async () => {
        await setup("keepass", ClientType.Web);
        component().formGroup.controls.formatChoice.setValue("keepass2xml");
        component().formGroup.controls.file.setValue({ name: "vault.xml" } as File);
        fixture.detectChanges();
        expect(fileErrors()).toBeNull();

        component().formGroup.controls.formatChoice.setValue("keepasskdbx");
        fixture.detectChanges();
        expect(fileErrors()).toHaveProperty("fileTypeNotSupported");

        component().formGroup.controls.formatChoice.setValue("keepass2xml");
        fixture.detectChanges();
        expect(fileErrors()).toBeNull();
      });

      it("accepts every extension the selected format accepts, including 1Password's plain .json under .1pux", async () => {
        await setup("1password", ClientType.Web);

        for (const name of ["export.1pux", "export.json", "EXPORT.1PUX"]) {
          component().formGroup.controls.file.setValue({ name } as File);
          fixture.detectChanges();
          expect(fileErrors()).toBeNull();
        }
      });

      it("does not validate a file while paste is the method", async () => {
        await setup("1password", ClientType.Web);
        component().formGroup.controls.file.setValue({ name: "export.png" } as File);
        fixture.detectChanges();
        expect(fileErrors()).toHaveProperty("fileTypeNotSupported");

        component().formGroup.controls.method.setValue("paste");
        fixture.detectChanges();

        expect(fileErrors()).toBeNull();
      });

      it("shows the message on the file field once it is touched", async () => {
        await setup("1password", ClientType.Web);
        component().formGroup.controls.file.setValue({ name: "export.png" } as File);
        component().formGroup.controls.file.markAsTouched();
        fixture.detectChanges();

        expect(byId("importer-controls_input_file").nativeElement.textContent).toContain(
          "fileTypeNotSupported",
        );
      });
    });

    it("does not resolve an ordinary vendor's empty candidate set from a leftover formatChoice value", async () => {
      await setup("dashlane", ClientType.Web);
      fixture.detectChanges();

      expect(component().candidateFormats()).toEqual([]);
      expect(component().resolvedFormat()).toBeUndefined();
    });

    it("keeps the user's format choice when a file with a different extension is chosen", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      component().formGroup.controls.formatChoice.setValue("1passwordmaccsv");

      component().formGroup.controls.file.setValue({ name: "export.1pux" } as File);
      fixture.detectChanges();

      expect(component().formGroup.controls.formatChoice.value).toBe("1passwordmaccsv");
      expect(component().resolvedFormat()).toBe("1passwordmaccsv");
    });

    it("lets the user change the choice after a file is chosen, and the new choice decides the format", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "first.csv" } as File);
      fixture.detectChanges();
      component().formGroup.controls.formatChoice.setValue("1passwordmaccsv");
      fixture.detectChanges();
      expect(component().resolvedFormat()).toBe("1passwordmaccsv");

      component().formGroup.controls.formatChoice.setValue("1passwordwincsv");
      fixture.detectChanges();

      expect(component().resolvedFormat()).toBe("1passwordwincsv");
    });

    it("re-derives the filename correctly after switching away from file method and back", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.1pux" } as File);
      fixture.detectChanges();
      expect(component().resolvedFormat()).toBe("1password1pux");

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      component().formGroup.controls.method.setValue("file");
      fixture.detectChanges();

      expect(component().chosenFileName()).toBe("export.1pux");
      expect(component().resolvedFormat()).toBe("1password1pux");
    });

    describe("paste method", () => {
      it("offers every paste-capable format once content is present, for a vendor whose siblings aren't shape-narrowable (1Password)", async () => {
        await setup("1password", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue('{"some": "json"}');
        fixture.detectChanges();

        expect(
          component()
            .candidateFormats()
            .map((o: ImportOption) => o.id),
        ).toEqual(["1password1pux", "1password1pif", "1passwordmaccsv", "1passwordwincsv"]);
        expect(component().needsFormatDisambiguation()).toBe(true);
      });

      it("decides the format from the selection, not from what was pasted", async () => {
        await setup("1password", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue(
          "url,username,password\nhttps://example.com,me,hunter2",
        );
        fixture.detectChanges();

        // The seeded default stays selected even though the content looks like csv.
        expect(component().resolvedFormat()).toBe("1password1pux");

        component().formGroup.controls.formatChoice.setValue("1passwordmaccsv");
        fixture.detectChanges();

        expect(component().resolvedFormat()).toBe("1passwordmaccsv");
      });

      it("keeps an explicit choice when the content is edited further without changing the candidate set", async () => {
        // 1Password is never shape-narrowable, so needsFormatDisambiguation() stays true on every
        // keystroke, not just the one that created the collision.
        await setup("1password", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue(
          "url,username,password\nhttps://example.com,me,hunter2",
        );
        fixture.detectChanges();
        component().formGroup.controls.formatChoice.setValue("1passwordmaccsv");
        fixture.detectChanges();

        component().formGroup.controls.fileContents.setValue(
          "url,username,password\nhttps://example.com,me,hunter2\nmore,rows,here",
        );
        fixture.detectChanges();

        expect(component().formGroup.controls.formatChoice.value).toBe("1passwordmaccsv");
        expect(component().resolvedFormat()).toBe("1passwordmaccsv");
      });

      it("keeps the seeded formatChoice when content is pasted, and the dropdown's items don't change", async () => {
        await setup("1password", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        fixture.detectChanges();
        const itemIds = () =>
          component()
            .formatChoiceItems()
            .map((item: { id: string }) => item.id);
        const itemsBefore = itemIds();
        expect(component().formGroup.controls.formatChoice.value).toBe("1password1pux");

        component().formGroup.controls.fileContents.setValue('{"some": "json"}');
        fixture.detectChanges();

        expect(component().formGroup.controls.formatChoice.value).toBe("1password1pux");
        expect(itemIds()).toEqual(itemsBefore);
        expect(component().resolvedFormat()).toBe("1password1pux");
      });

      it("shows no candidates until content is actually present", async () => {
        await setup("dashlane", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        fixture.detectChanges();

        expect(component().candidateFormats()).toEqual([]);
      });

      it("narrows to the single matching format by content shape for a shape-narrowable vendor, needing no explicit choice", async () => {
        await setup("dashlane", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue('{"some": "json"}');
        fixture.detectChanges();

        expect(component().needsFormatDisambiguation()).toBe(false);
        expect(component().resolvedFormat()).toBe("dashlanejson");
      });

      it("narrows to the csv sibling for a shape-narrowable vendor when the content doesn't look like json/xml", async () => {
        await setup("dashlane", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue(
          "url,username,password\nhttps://example.com,me,hunter2",
        );
        fixture.detectChanges();

        expect(component().needsFormatDisambiguation()).toBe(false);
        expect(component().resolvedFormat()).toBe("dashlanecsv");
      });

      it("narrows to the xml sibling for a shape-narrowable vendor with an xml/csv pair (Delinea)", async () => {
        await setup("delinea", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue('<?xml version="1.0"?><root></root>');
        fixture.detectChanges();

        expect(component().needsFormatDisambiguation()).toBe(false);
        expect(component().resolvedFormat()).toBe("delineaxml");
      });

      it("doesn't list keepasskdbx in the pre-content fallback, since it can't be pasted", async () => {
        await setup("keepass", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        fixture.detectChanges();

        // Must match pasteFormatsHint(), which already excludes keepasskdbx (pasteFormats is []).
        const ids = component()
          .formatChoiceOptions()
          .map((option: ImportOption) => option.id);
        expect(ids).toEqual(["keepass2xml", "keepassxcsv"]);
      });

      it("narrows KeePass's xml/csv pair by shape, now that keepassxcsv joined the same picker card", async () => {
        await setup("keepass", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue('<?xml version="1.0"?><root></root>');
        fixture.detectChanges();

        expect(component().needsFormatDisambiguation()).toBe(false);
        expect(component().resolvedFormat()).toBe("keepass2xml");
      });

      it("keeps KeePass on the selected xml format when csv-looking content is pasted, and flags the mismatch", async () => {
        await setup("keepass", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue(
          "url,username,password\nhttps://example.com,me,hunter2",
        );
        fixture.detectChanges();

        expect(component().resolvedFormat()).toBe("keepass2xml");
        expect(component().formGroup.controls.fileContents.errors).toEqual({
          pasteContentFormatMismatch: { message: "importDataFormatInvalid" },
        });
      });

      it("clears the mismatch error when the selection is changed to match the content", async () => {
        await setup("keepass", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue(
          "url,username,password\nhttps://example.com,me,hunter2",
        );
        fixture.detectChanges();
        expect(component().formGroup.controls.fileContents.invalid).toBe(true);

        pickFormat("keepassxcsv");

        expect(component().formGroup.controls.fileContents.valid).toBe(true);
        expect(component().resolvedFormat()).toBe("keepassxcsv");
      });

      it("clears the mismatch error when the content is edited to match the selection", async () => {
        await setup("keepass", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue("url,username,password");
        fixture.detectChanges();
        expect(component().formGroup.controls.fileContents.invalid).toBe(true);

        component().formGroup.controls.fileContents.setValue('<?xml version="1.0"?><root></root>');
        fixture.detectChanges();

        expect(component().formGroup.controls.fileContents.valid).toBe(true);
      });

      it("blocks submit() with the inline mismatch error, and never reaches onContinue()", async () => {
        await setup("keepass", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue("url,username,password");
        fixture.detectChanges();
        const continueSpy = jest.fn();
        component().continue.subscribe(continueSpy);

        await component().submit();
        fixture.detectChanges();

        expect(component().formGroup.controls.fileContents.touched).toBe(true);
        expect(continueSpy).not.toHaveBeenCalled();
        expect(importService.import).not.toHaveBeenCalled();
      });

      it("never flags a mismatch for a format with no distinguishable shape (1Password .1pif)", async () => {
        await setup("1password", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        pickFormat("1password1pif");

        component().formGroup.controls.fileContents.setValue('{"title":"x"}');
        fixture.detectChanges();

        expect(component().formGroup.controls.fileContents.valid).toBe(true);
      });

      it("never flags a mismatch for a vendor with no dropdown (Dashlane resolves from the content)", async () => {
        await setup("dashlane", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue('{"some": "json"}');
        fixture.detectChanges();

        expect(component().formGroup.controls.fileContents.valid).toBe(true);
        expect(component().resolvedFormat()).toBe("dashlanejson");
      });

      it("stays valid and resolved when an input event re-emits identical pasted content", async () => {
        // pastedContent() dedupes as a toSignal, so this must not leave formatChoice null-and-required
        // with nothing left to re-seed it.
        await setup("keepass", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        const content = '<?xml version="1.0"?><root></root>';
        component().formGroup.controls.fileContents.setValue(content);
        fixture.detectChanges();
        expect(component().resolvedFormat()).toBe("keepass2xml");

        component().formGroup.controls.fileContents.setValue(content);
        fixture.detectChanges();

        expect(component().formGroup.controls.formatChoice.valid).toBe(true);
        expect(component().resolvedFormat()).toBe("keepass2xml");
      });

      it("still requires an explicit choice for 1Password's Windows/Mac csv pair, since content shape can't tell them apart", async () => {
        await setup("1password", ClientType.Web);
        component().formGroup.controls.method.setValue("paste");
        component().formGroup.controls.fileContents.setValue(
          "url,username,password\nhttps://example.com,me,hunter2",
        );
        fixture.detectChanges();

        expect(
          component()
            .candidateFormats()
            .map((o: ImportOption) => o.id),
        ).toEqual(["1password1pux", "1password1pif", "1passwordmaccsv", "1passwordwincsv"]);
        expect(component().needsFormatDisambiguation()).toBe(true);
      });
    });
  });

  describe("format choice required validation", () => {
    it("marks formatChoice required, with the required affordances, and always seeds it for an always-prompt vendor", async () => {
      await setup("1password", ClientType.Web);
      fixture.detectChanges();

      expect(component().formGroup.controls.formatChoice.hasValidator(Validators.required)).toBe(
        true,
      );
      expect(component().formGroup.controls.formatChoice.valid).toBe(true);
      expect(fixture.nativeElement.textContent).toContain("(required)");
    });

    it("never leaves an always-prompt vendor's formatChoice blank after a file is chosen", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.csv" } as File);
      fixture.detectChanges();

      expect(component().formGroup.controls.formatChoice.value).not.toBeNull();
      expect(component().formGroup.controls.formatChoice.valid).toBe(true);
      expect(byId("importer-controls_select_format-choice")).toBeTruthy();
    });

    it("disables and resets formatChoice (value and touched) when primaryMode leaves manual, independent of needsFormatDisambiguation() — the value isn't cleared by a primaryMode toggle, only by a method switch or a new file", async () => {
      await setup("keeper", ClientType.Desktop);
      component().toggleToManual();
      fixture.detectChanges();

      // Simulates a stale enabled+touched+selected formatChoice left over from manual mode.
      component().formGroup.controls.formatChoice.enable();
      component().formGroup.controls.formatChoice.setValue("1passwordmaccsv");
      component().formGroup.controls.formatChoice.markAsTouched();

      component().toggleToAlternate();
      fixture.detectChanges();

      expect(component().formGroup.controls.formatChoice.disabled).toBe(true);
      expect(component().formGroup.controls.formatChoice.touched).toBe(false);
      expect(component().formGroup.controls.formatChoice.value).toBeNull();
    });
  });

  describe("file required validation", () => {
    it("marks the file control required in file mode", async () => {
      await setup("dashlane", ClientType.Web);

      expect(component().formGroup.controls.file.hasValidator(Validators.required)).toBe(true);
      expect(component().formGroup.controls.file.invalid).toBe(true);
    });

    it("clears the file control's required validator in paste mode", async () => {
      await setup("dashlane", ClientType.Web);

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();

      expect(component().formGroup.controls.file.hasValidator(Validators.required)).toBe(false);
      expect(component().formGroup.controls.file.invalid).toBe(false);
    });

    it("blocks submit() with an inline required error, and never reaches onContinue(), when no file is chosen in file mode", async () => {
      await setup("dashlane", ClientType.Web);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().submit();
      fixture.detectChanges();

      expect(component().formGroup.controls.file.touched).toBe(true);
      expect(continueSpy).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();

      const bitError = byId("importer-controls_input_file").query(By.css("bit-error"));
      expect(bitError.nativeElement.textContent).toContain("importFileRequired");
    });

    it("does not show the required error when the file picker blurs with no file chosen", async () => {
      await setup("dashlane", ClientType.Web);

      component().formGroup.controls.file.markAsTouched();
      fixture.detectChanges();

      expect(component().formGroup.controls.file.touched).toBe(false);
      expect(byId("importer-controls_input_file").query(By.css("bit-error"))).toBeNull();
    });

    it("keeps the required error when the picker blurs after a failed submit()", async () => {
      await setup("dashlane", ClientType.Web);

      await component().submit();
      component().formGroup.controls.file.markAsTouched();
      fixture.detectChanges();

      expect(component().formGroup.controls.file.touched).toBe(true);
      expect(byId("importer-controls_input_file").query(By.css("bit-error"))).not.toBeNull();
    });

    it("touches the file control when a file is chosen", async () => {
      await setup("dashlane", ClientType.Web);

      component().formGroup.controls.file.markAsTouched();
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));

      expect(component().formGroup.controls.file.touched).toBe(true);
    });

    it("lets submit() proceed once a file is chosen in file mode", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      fixture.detectChanges();
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().submit();

      expect(continueSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("paste required validation", () => {
    it("marks the fileContents control required in paste mode", async () => {
      await setup("dashlane", ClientType.Web);

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();

      expect(component().formGroup.controls.fileContents.invalid).toBe(true);
      expect(component().formGroup.controls.fileContents.errors).toEqual({
        pasteContentRequired: { message: "importPasteContentRequired" },
        required: true,
      });
    });

    it("keeps Validators.required in the mix (not replaced by the trim-aware validator alone), so the field still renders as required before any submit attempt", async () => {
      await setup("dashlane", ClientType.Web);

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();

      expect(component().formGroup.controls.fileContents.hasValidator(Validators.required)).toBe(
        true,
      );
      const textarea: HTMLTextAreaElement = byId(
        "importer-controls_textarea_file-contents",
      ).nativeElement;
      expect(textarea.required).toBe(true);
      expect(fixture.nativeElement.textContent).toContain("(required)");
    });

    it("lets the pasted contents textarea span the full width", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();

      const textarea: HTMLElement = byId("importer-controls_textarea_file-contents").nativeElement;
      expect(textarea.closest("bit-form-field")!.classList).not.toContain("tw-max-w-md");
    });

    it("also treats whitespace-only paste content as required-but-missing, not just a truly empty string", async () => {
      await setup("dashlane", ClientType.Web);

      component().formGroup.controls.method.setValue("paste");
      component().formGroup.controls.fileContents.setValue("   \n  ");
      fixture.detectChanges();

      expect(component().formGroup.controls.fileContents.invalid).toBe(true);
      expect(component().formGroup.controls.fileContents.errors).toEqual({
        pasteContentRequired: { message: "importPasteContentRequired" },
      });
    });

    it("clears the fileContents control's validator in file mode", async () => {
      await setup("dashlane", ClientType.Web);

      expect(component().formGroup.controls.fileContents.invalid).toBe(false);
      expect(component().formGroup.controls.fileContents.errors).toBeNull();
    });

    it("blocks submit() with an inline required error, and never reaches onContinue(), when nothing is pasted in paste mode", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().submit();
      fixture.detectChanges();

      expect(component().formGroup.controls.fileContents.touched).toBe(true);
      expect(continueSpy).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();

      const bitErrors = fixture.debugElement.queryAll(By.css("bit-error"));
      expect(bitErrors.length).toBe(1);
      expect(bitErrors[0].nativeElement.textContent).toContain("importPasteContentRequired");
    });

    it("checks the required validator before the personal ownership policy, so a policy-restricted user still sees the real problem first", async () => {
      policyService.policyAppliesToUser$.mockReturnValue(of(true));
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().submit();

      expect(continueSpy).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: "personalOwnershipPolicyInEffectImports" }),
      );
    });

    it("also blocks submit() inline for whitespace-only paste content, before the personal ownership policy check", async () => {
      policyService.policyAppliesToUser$.mockReturnValue(of(true));
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.method.setValue("paste");
      component().formGroup.controls.fileContents.setValue("   ");
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().submit();

      expect(continueSpy).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("lets submit() proceed once content is pasted in paste mode", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.method.setValue("paste");
      component().formGroup.controls.fileContents.setValue("a,b");
      fixture.detectChanges();
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().submit();

      expect(continueSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("touched state across method switches", () => {
    it("does not show a stale required error on fileContents after switching from a blocked file-mode submit to paste", async () => {
      await setup("dashlane", ClientType.Web);

      // markAllAsTouched() touches every control, enabled or not.
      await component().submit();
      fixture.detectChanges();
      expect(component().formGroup.controls.file.touched).toBe(true);

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();

      expect(component().formGroup.controls.fileContents.touched).toBe(false);
      expect(fixture.debugElement.queryAll(By.css("bit-error")).length).toBe(0);
    });

    it("does not show a stale required error on file after switching from a blocked paste-mode submit to file", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();

      await component().submit();
      fixture.detectChanges();
      expect(component().formGroup.controls.fileContents.touched).toBe(true);

      component().formGroup.controls.method.setValue("file");
      fixture.detectChanges();

      expect(component().formGroup.controls.file.touched).toBe(false);
      expect(fixture.debugElement.queryAll(By.css("bit-error")).length).toBe(0);
    });

    it("does not show a stale required error on file/fileContents after switching from a blocked chromium submit to manual", async () => {
      await setup("chromecsv", ClientType.Desktop);

      // markAllAsTouched() touches file/fileContents even though chromium mode keeps them disabled.
      await component().submit();
      fixture.detectChanges();
      expect(component().formGroup.controls.file.touched).toBe(true);
      expect(component().formGroup.controls.fileContents.touched).toBe(true);

      component().toggleToManual();
      fixture.detectChanges();

      expect(component().formGroup.controls.file.touched).toBe(false);
      expect(component().formGroup.controls.fileContents.touched).toBe(false);
      expect(fixture.debugElement.queryAll(By.css("bit-error")).length).toBe(0);
    });

    it("does not show the required error on picker blur after a blocked chromium submit and a switch to manual", async () => {
      await setup("chromecsv", ClientType.Desktop);
      await component().submit();
      fixture.detectChanges();
      component().toggleToManual();
      fixture.detectChanges();

      component().formGroup.controls.file.markAsTouched();
      fixture.detectChanges();

      expect(component().formGroup.controls.file.touched).toBe(false);
    });

    it("shows a wrong-type file's error on the first pick, where the picker touches before it sets the value", async () => {
      await setup("1password", ClientType.Web);

      component().formGroup.controls.file.markAsTouched();
      component().formGroup.controls.file.setValue({ name: "export.png" } as File);
      fixture.detectChanges();

      expect(component().formGroup.controls.file.touched).toBe(true);
      expect(byId("importer-controls_input_file").nativeElement.textContent).toContain(
        "fileTypeNotSupported",
      );
    });

    it("does not show a stale required error on profile after switching from a blocked manual submit to chromium", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      await setup("chromecsv", ClientType.Desktop);
      component().toggleToManual();
      fixture.detectChanges();

      await component().submit();
      fixture.detectChanges();
      expect(component().formGroup.controls.profile.touched).toBe(true);

      component().toggleToAlternate();
      fixture.detectChanges();

      expect(component().formGroup.controls.profile.touched).toBe(false);
      expect(fixture.debugElement.queryAll(By.css("bit-error")).length).toBe(0);
    });
  });

  describe("instructions callout", () => {
    it("renders both the alias preamble and the help link for a Chromium-alias vendor in manual mode, not either/or", async () => {
      await setup("bravecsv", ClientType.Web);

      expect(byId("importer-controls_radio_file")).toBeTruthy();
      expect(fixture.nativeElement.textContent).toContain("importChromiumAliasPreamble");
      const link = fixture.debugElement.query(By.css("bit-callout a"));
      expect(link.nativeElement.getAttribute("href")).toBe(
        "https://bitwarden.com/help/import-from-chrome/",
      );
    });

    it("renders the GNOME export steps in manual mode", async () => {
      await setup("gnomejson", ClientType.Web);

      const callout = fixture.debugElement.query(By.css("bit-callout"));
      expect(callout.nativeElement.textContent).toContain("importGnomeInstructionsIntro");
      expect(callout.nativeElement.textContent).toContain("my_passwords.json");
    });

    it("renders the Zoho export steps in manual mode", async () => {
      await setup("zohovaultcsv", ClientType.Web);

      const callout = fixture.debugElement.query(By.css("bit-callout"));
      expect(callout.nativeElement.textContent).toContain("importZohoInstructions");
      expect(callout.nativeElement.textContent).toContain("zoho_export.csv");
    });

    it("ends the manual-mode callout at the help link, with no trailing period", async () => {
      await setup("bravecsv", ClientType.Web);

      const callout = fixture.debugElement.query(By.css("bit-callout"));
      expect(callout.nativeElement.textContent.trim().endsWith(".")).toBe(false);
    });

    it("renders both the alias preamble and the help link for a Chromium-alias vendor in chromium mode", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "bravecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      await setup("bravecsv", ClientType.Desktop);
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component().primaryMode()).toBe("chromium");
      expect(fixture.nativeElement.textContent).toContain("importChromiumAliasPreamble");
      const link = fixture.debugElement.query(By.css("bit-callout a"));
      expect(link.nativeElement.getAttribute("href")).toBe(
        "https://bitwarden.com/help/import-from-chrome/",
      );
    });
  });

  describe("kdbx credentials", () => {
    it("stays disabled for a non-kdbx resolved format", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.formatChoice.setValue("keepass2xml");
      component().formGroup.controls.file.setValue({ name: "export.xml" } as File);
      fixture.detectChanges();

      expect(component().needsKdbxCredentials()).toBe(false);
      expect(component().formGroup.controls.kdbxPassword.disabled).toBe(true);
    });

    it("enables the master password field once a .kdbx file is chosen", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.kdbx" } as File);
      fixture.detectChanges();

      expect(component().resolvedFormat()).toBe("keepasskdbx");
      expect(component().needsKdbxCredentials()).toBe(true);
      expect(component().formGroup.controls.kdbxPassword.disabled).toBe(false);
    });

    it("reveals and enables the key file input only after addKeyFile()", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.kdbx" } as File);
      fixture.detectChanges();
      expect(component().showKeyFile()).toBe(false);
      expect(component().formGroup.controls.keyFile.disabled).toBe(true);

      component().addKeyFile();
      fixture.detectChanges();

      expect(component().showKeyFile()).toBe(true);
      expect(component().formGroup.controls.keyFile.disabled).toBe(false);
    });

    it("disables the master password and key file fields again, and hides the key file input, once the format is no longer kdbx", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.kdbx" } as File);
      fixture.detectChanges();
      component().addKeyFile();
      fixture.detectChanges();

      component().formGroup.controls.formatChoice.setValue("keepass2xml");
      component().formGroup.controls.file.setValue({ name: "export.xml" } as File);
      fixture.detectChanges();

      expect(component().needsKdbxCredentials()).toBe(false);
      expect(component().formGroup.controls.kdbxPassword.disabled).toBe(true);
      expect(component().formGroup.controls.keyFile.disabled).toBe(true);
      expect(component().showKeyFile()).toBe(false);
    });

    it("clears the master password and key file values, not just disabling them, once the format is no longer kdbx", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.kdbx" } as File);
      fixture.detectChanges();
      component().formGroup.controls.kdbxPassword.setValue("hunter2");
      component().addKeyFile();
      component().formGroup.controls.keyFile.setValue({ name: "keyfile.key" } as File);
      fixture.detectChanges();

      component().formGroup.controls.file.setValue({ name: "export.xml" } as File);
      fixture.detectChanges();

      expect(component().formGroup.controls.kdbxPassword.value).toBe("");
      expect(component().formGroup.controls.keyFile.value).toBeNull();

      component().formGroup.controls.file.setValue({ name: "export.kdbx" } as File);
      fixture.detectChanges();

      expect(component().formGroup.controls.kdbxPassword.value).toBe("");
    });

    it("clears the master password and key file when swapping one kdbx database for another, without ever leaving the kdbx branch", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "personal.kdbx" } as File);
      fixture.detectChanges();
      component().formGroup.controls.kdbxPassword.setValue("hunter2");
      component().addKeyFile();
      component().formGroup.controls.keyFile.setValue({ name: "personal.key" } as File);
      fixture.detectChanges();

      component().formGroup.controls.file.setValue({ name: "work.kdbx" } as File);
      fixture.detectChanges();

      expect(component().needsKdbxCredentials()).toBe(true);
      expect(component().formGroup.controls.kdbxPassword.value).toBe("");
      expect(component().formGroup.controls.keyFile.value).toBeNull();
      expect(component().showKeyFile()).toBe(false);
    });

    it("does not show a stale 'invalid master password' error on a different kdbx file that hasn't been touched yet", async () => {
      // setValue("") clears the value but not touched, so a stale error would else still show.
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "personal.kdbx" } as File);
      fixture.detectChanges();
      await component().submit();
      expect(component().formGroup.controls.kdbxPassword.touched).toBe(true);
      expect(component().formGroup.controls.kdbxPassword.invalid).toBe(true);

      component().formGroup.controls.file.setValue({ name: "work.kdbx" } as File);
      fixture.detectChanges();

      expect(component().formGroup.controls.kdbxPassword.touched).toBe(false);
    });

    it("keeps Validators.required alongside the custom validator, so the password field still renders as required before any submit attempt", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.kdbx" } as File);
      fixture.detectChanges();

      expect(component().formGroup.controls.kdbxPassword.hasValidator(Validators.required)).toBe(
        true,
      );
      const input: HTMLInputElement = byId("importer-controls_input_kdbx-password").nativeElement;
      expect(input.required).toBe(true);
      expect(fixture.nativeElement.textContent).toContain("(required)");
    });

    it("shows the specific 'password is required' error, not the generic required message, when both validators fail on an empty value", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.kdbx" } as File);
      fixture.detectChanges();

      await component().submit();
      fixture.detectChanges();

      const bitErrors = fixture.debugElement.queryAll(By.css("bit-error"));
      expect(bitErrors.length).toBe(1);
      expect(bitErrors[0].nativeElement.textContent).toContain("kdbxPasswordRequired");
      expect(bitErrors[0].nativeElement.textContent).not.toContain("inputRequired");
    });

    it("renders the format dropdown and kdbx credentials before the file upload control, not after", async () => {
      // The dropdown is the control: picking .kdbx is what makes the password/key-file fields
      // relevant at all, so it (and they) must precede the upload input they gate, not follow it.
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.formatChoice.setValue("keepasskdbx");
      fixture.detectChanges();

      const dropdown = byId("importer-controls_select_format-choice").nativeElement;
      const password = byId("importer-controls_input_kdbx-password").nativeElement;
      const upload = byId("importer-controls_input_file").nativeElement;

      expect(
        dropdown.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        password.compareDocumentPosition(upload) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it("caps the format dropdown and KeePass master password at the bounded-input width (tw-max-w-md), but not the file upload", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.formatChoice.setValue("keepasskdbx");
      fixture.detectChanges();

      const fieldOf = (id: string) =>
        (byId(id).nativeElement as HTMLElement).closest("bit-form-field")!.classList;

      expect(fieldOf("importer-controls_select_format-choice")).toContain("tw-max-w-md");
      expect(fieldOf("importer-controls_input_kdbx-password")).toContain("tw-max-w-md");
      const upload: HTMLElement = byId("importer-controls_input_file").nativeElement;
      expect(upload.querySelector("bit-form-field")!.classList).not.toContain("tw-max-w-md");
    });
  });

  describe("Bitwarden file password", () => {
    const accountEncrypted = JSON.stringify({
      encrypted: true,
      encKeyValidation_DO_NOT_EDIT: "enc-key-validation",
      items: [],
      folders: [],
    });
    const passwordProtected = JSON.stringify({
      encrypted: true,
      passwordProtected: true,
      salt: "salt",
      kdfIterations: 600000,
      kdfType: 0,
      encKeyValidation_DO_NOT_EDIT: "enc-key-validation",
      data: "encrypted-data",
    });

    // The password card appears on Continue, not when the file is picked.
    const chooseProtectedFileAndContinue = async () => {
      component().formGroup.controls.file.setValue(new File([passwordProtected], "export.json"));
      fixture.detectChanges();
      await flushFileRead();
      fixture.detectChanges();
      await component().submit();
      fixture.detectChanges();
    };

    it("needs no password for an account-encrypted export", async () => {
      await setup("bitwarden", ClientType.Web);
      component().formGroup.controls.file.setValue(new File([accountEncrypted], "export.json"));
      fixture.detectChanges();
      await flushFileRead();
      fixture.detectChanges();

      expect(component().needsFilePassword()).toBe(false);
      expect(component().formGroup.controls.filePassword.disabled).toBe(true);
      expect(byId("importer-controls_input_file")).toBeTruthy();
      expect(byId("importer-controls_input_file-password")).toBeFalsy();
    });

    it("shows a toast, not the generic error dialog, when an account-encrypted export can't be decrypted by the current account", async () => {
      await setup("bitwarden", ClientType.Web);
      component().formGroup.controls.file.setValue(new File([accountEncrypted], "export.json"));
      fixture.detectChanges();
      await flushFileRead();
      fixture.detectChanges();

      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockRejectedValue(
        new ImportResultError("importEncKeyError", ImportResultErrorKey.AccountMismatch),
      );

      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);
      await component().onContinue();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "importAccountMismatchError" }),
      );
      expect(dialogService.open).not.toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.anything(),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("shows the generic error dialog, not a toast, for a malformed export with no errorKey", async () => {
      // A blank encKeyValidation_DO_NOT_EDIT or a missing decryption key are real failures, but
      // neither is specifically an account mismatch — BitwardenEncryptedJsonImporter throws a
      // plain ImportResultError (no errorKey) for both, which must fall through to the generic
      // dialog rather than the account-mismatch toast.
      await setup("bitwarden", ClientType.Web);
      component().formGroup.controls.file.setValue(new File([accountEncrypted], "export.json"));
      fixture.detectChanges();
      await flushFileRead();
      fixture.detectChanges();

      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockRejectedValue(new ImportResultError("importEncKeyError"));

      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);
      await component().onContinue();

      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.anything(),
      );
      expect(toastService.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: "importAccountMismatchError" }),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("opens the error dialog with an Error carrying the message when the rejection isn't an Error", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      fixture.detectChanges();

      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockRejectedValue("plain string rejection");

      await component().onContinue();

      const [, config] = dialogService.open.mock.calls.find(
        ([component]) => component === ImportErrorDialogComponent,
      ) as [unknown, { data: unknown }];
      expect(config.data).toBeInstanceOf(Error);
      expect((config.data as Error).message).toBe("plain string rejection");
    });

    it("skips the password-protection peek entirely for a Bitwarden CSV file, not just failing it silently", async () => {
      // The Bitwarden picker card covers both bitwardenjson and bitwardencsv — the peek must key
      // off the resolved sub-format, not the picker card's importType(), or a CSV pick triggers a
      // doomed read+parse attempt on every file selection.
      await setup("bitwarden", ClientType.Web);
      component().formGroup.controls.file.setValue(
        new File(["url,username,password\nhttps://example.com,me,hunter2"], "export.csv"),
      );
      fixture.detectChanges();
      await flushFileRead();
      fixture.detectChanges();

      expect(component().resolvedFormat()).toBe("bitwardencsv");
      expect(component().needsFilePassword()).toBe(false);
      expect(logService.error).not.toHaveBeenCalled();
    });

    it("never logs the raw parse error when a chosen .json file isn't valid JSON — it can embed a fragment of the file's own content", async () => {
      // V8's JSON.parse SyntaxError embeds the first ~12 characters of the input in its message
      // (e.g. `Unexpected token 's', "secret-can"... is not valid JSON`) — logging the raw error
      // would put real file content in the log. Only a safe, content-free descriptor may be logged.
      const fileContent = "secret-canary-value and some more text that is not json";
      let parseErrorMessage = "";
      try {
        JSON.parse(fileContent);
      } catch (error) {
        parseErrorMessage = (error as Error).message;
      }
      // Guards the test itself: if this ever stops reproducing a real leak (e.g. a V8 change),
      // fail loudly here instead of silently passing for the wrong reason.
      expect(parseErrorMessage).toContain(fileContent.slice(0, 10));

      await setup("bitwarden", ClientType.Web);
      component().formGroup.controls.file.setValue(new File([fileContent], "export.json"));
      fixture.detectChanges();
      await flushFileRead();
      fixture.detectChanges();

      expect(logService.error).toHaveBeenCalledTimes(1);
      const loggedArgs = logService.error.mock.calls[0];
      for (const arg of loggedArgs) {
        expect(String(arg)).not.toContain(fileContent.slice(0, 10));
      }
      expect(component().needsFilePassword()).toBe(false);
    });

    it("blocks submit() and disables Continue while the password-protection peek hasn't resolved yet", async () => {
      await setup("bitwarden", ClientType.Web);
      component().formGroup.controls.file.setValue(new File([passwordProtected], "export.json"));
      fixture.detectChanges();

      expect(component().filePasswordCheckPending()).toBe(true);
      expect(
        byId("importer-controls_button_continue").nativeElement.getAttribute("aria-disabled"),
      ).toBe("true");

      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());
      await component().submit();
      expect(importService.getImporter).not.toHaveBeenCalled();

      await flushFileRead();
      fixture.detectChanges();

      expect(component().filePasswordCheckPending()).toBe(false);
      expect(
        byId("importer-controls_button_continue").nativeElement.getAttribute("aria-disabled"),
      ).not.toBe("true");

      // Unblocked: Continue only brings up the password card, it doesn't import yet.
      await component().submit();
      expect(component().needsFilePassword()).toBe(true);
      expect(importService.getImporter).not.toHaveBeenCalled();

      // Fill in the now-required password to confirm submit() proceeds once satisfied.
      component().formGroup.controls.filePassword.setValue("hunter2");
      await component().submit();
      expect(importService.getImporter).toHaveBeenCalled();
    });

    it("doesn't submit an empty password when Continue is called directly while the peek is still pending", async () => {
      // The race finding 1 closes: without a pending gate, needsFilePassword() is read after an
      // await, so the peek can flip from false to true mid-submit and the empty inline field value
      // gets submitted as the password instead of being blocked outright.
      await setup("bitwarden", ClientType.Web);
      component().formGroup.controls.file.setValue(new File([passwordProtected], "export.json"));
      fixture.detectChanges();
      expect(component().filePasswordCheckPending()).toBe(true);

      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());

      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);
      await component().onContinue();

      expect(importService.getImporter).not.toHaveBeenCalled();
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("keeps the upload control when a protected file is picked, then replaces it with an inline password field on Continue", async () => {
      await setup("bitwarden", ClientType.Web);
      component().formGroup.controls.file.setValue(new File([passwordProtected], "export.json"));
      fixture.detectChanges();
      await flushFileRead();
      fixture.detectChanges();

      expect(component().needsFilePassword()).toBe(false);
      expect(byId("importer-controls_input_file")).toBeTruthy();
      expect(byId("importer-controls_input_file-password")).toBeFalsy();

      await component().submit();
      fixture.detectChanges();

      expect(component().needsFilePassword()).toBe(true);
      expect(component().formGroup.controls.filePassword.disabled).toBe(false);
      expect(byId("importer-controls_input_file-password")).toBeTruthy();
      expect(byId("importer-controls_input_file")).toBeFalsy();
      expect(importService.getImporter).not.toHaveBeenCalled();
    });

    it("caps the file password field at the bounded-input width (tw-max-w-md)", async () => {
      await setup("bitwarden", ClientType.Web);
      component().formGroup.controls.file.setValue(new File([passwordProtected], "export.json"));
      fixture.detectChanges();
      await flushFileRead();
      fixture.detectChanges();
      await component().submit();
      fixture.detectChanges();

      const input: HTMLElement = byId("importer-controls_input_file-password").nativeElement;
      expect(input.closest("bit-form-field")!.classList).toContain("tw-max-w-md");
    });

    it("swaps the subtitle on the password card and shows no hint under the field", async () => {
      await setup("bitwarden", ClientType.Web);
      const subtitle = () =>
        fixture.debugElement.query(By.css('p[bitTypography="body1"]')).nativeElement.textContent;
      component().formGroup.controls.file.setValue(new File([passwordProtected], "export.json"));
      fixture.detectChanges();
      await flushFileRead();
      fixture.detectChanges();
      expect(subtitle()).toContain("importDataManualSubtitleV2");

      await component().submit();
      fixture.detectChanges();

      expect(subtitle()).toContain("filePasswordProtectedSubtitle");
      expect(fixture.debugElement.queryAll(By.css("bit-hint")).length).toBe(0);
    });

    it("announces the upload-to-password-field swap for screen readers, politely rather than interrupting", async () => {
      await setup("bitwarden", ClientType.Web);
      await chooseProtectedFileAndContinue();

      expect(liveAnnouncer.announce).toHaveBeenCalledWith("filePassword", "polite");
    });

    it("hides the method radio group once the inline password field appears, per Figma — only heading, callout, the field, and Back/Continue remain", async () => {
      await setup("bitwarden", ClientType.Web);
      expect(byId("importer-controls_radio_file")).toBeTruthy();

      await chooseProtectedFileAndContinue();

      expect(byId("importer-controls_radio_file")).toBeFalsy();
      expect(byId("importer-controls_radio_paste")).toBeFalsy();
    });

    it("shows a fresh step 2, not step 1 or the upload page as left, when Back is pressed on the password card", async () => {
      await setup("bitwarden", ClientType.Web);
      const backSpy = jest.fn();
      component().back.subscribe(backSpy);
      await chooseProtectedFileAndContinue();
      component().formGroup.controls.filePassword.setValue("hunter2");

      component().onBack();
      fixture.detectChanges();

      expect(backSpy).not.toHaveBeenCalled();
      expect(component().needsFilePassword()).toBe(false);
      expect(component().formGroup.controls.file.value).toBeNull();
      expect(component().formGroup.controls.filePassword.value).toBe("");
      expect(component().formGroup.controls.method.value).toBe("file");
      expect(byId("importer-controls_input_file")).toBeTruthy();
      expect(byId("importer-controls_input_file-password")).toBeFalsy();

      component().onBack();
      expect(backSpy).toHaveBeenCalledTimes(1);
    });

    it("shows the specific 'file password is required' error, not the generic required message, on an empty submit", async () => {
      await setup("bitwarden", ClientType.Web);
      await chooseProtectedFileAndContinue();

      await component().submit();
      fixture.detectChanges();
      // A second flush: the password field only existed from the async peek a moment earlier, so
      // its error-display subscription (set up in ngAfterViewInit) needs one more tick to settle
      // before it reflects submit()'s touched/invalid state.
      await fixture.whenStable();
      fixture.detectChanges();

      const bitErrors = fixture.debugElement.queryAll(By.css("bit-error"));
      expect(bitErrors.length).toBe(1);
      expect(bitErrors[0].nativeElement.textContent).toContain("filePasswordRequired");
      expect(bitErrors[0].nativeElement.textContent).not.toContain("inputRequired");
    });

    it("resets the password field and re-shows the upload control once a non-protected file replaces the protected one", async () => {
      await setup("bitwarden", ClientType.Web);
      await chooseProtectedFileAndContinue();
      component().formGroup.controls.filePassword.setValue("hunter2");

      component().formGroup.controls.file.setValue(new File([accountEncrypted], "export2.json"));
      fixture.detectChanges();
      await flushFileRead();
      fixture.detectChanges();

      expect(component().needsFilePassword()).toBe(false);
      expect(component().formGroup.controls.filePassword.value).toBe("");
      expect(byId("importer-controls_input_file")).toBeTruthy();
    });

    it("passes the inline field's value directly to the importer, not the dialog-based prompt", async () => {
      await setup("bitwarden", ClientType.Web);
      await chooseProtectedFileAndContinue();
      component().formGroup.controls.filePassword.setValue("hunter2");

      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());

      await component().onContinue();

      expect(dialogService.open).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ ariaModal: true }),
      );
      const [, passwordCallback] = importService.getImporter.mock.calls[0];
      await expect(passwordCallback()).resolves.toBe("hunter2");
    });

    it("shows an inline error and doesn't open the generic error dialog when the password is wrong", async () => {
      await setup("bitwarden", ClientType.Web);
      await chooseProtectedFileAndContinue();
      component().formGroup.controls.filePassword.setValue("wrong-password");

      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockRejectedValue(
        new ImportResultError("invalidFilePassword", ImportResultErrorKey.InvalidFilePassword),
      );

      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);
      await component().onContinue();
      fixture.detectChanges();

      expect(component().formGroup.controls.filePassword.hasError("invalidFilePassword")).toBe(
        true,
      );
      // The displayed text is filePasswordInvalidV2's short wording, not the longer pre-existing
      // invalidFilePassword message (which is still used as errorMessage on the thrown error for
      // other consumers, but must not be what's shown inline here).
      expect(
        component().formGroup.controls.filePassword.getError("invalidFilePassword").message,
      ).toBe("filePasswordInvalidV2");
      expect(dialogService.open).not.toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.anything(),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("distinguishes a wrong password by errorKey, not by matching errorMessage text", async () => {
      // A same-message but keyless error (the realistic shape every OTHER importer's errorMessage
      // produces) must NOT be treated as a wrong password — proves the check is structural
      // (ImportResultError.errorKey), not a coincidental string match against translated text.
      await setup("bitwarden", ClientType.Web);
      await chooseProtectedFileAndContinue();
      component().formGroup.controls.filePassword.setValue("hunter2");

      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockRejectedValue(new ImportResultError("invalidFilePassword"));

      await component().onContinue();

      expect(component().formGroup.controls.filePassword.hasError("invalidFilePassword")).toBe(
        false,
      );
      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.anything(),
      );
    });

    it("doesn't stay stuck wanting a password field that's never rendered after switching to paste", async () => {
      // needsFilePassword() depends on filePasswordProtected(), which tracks chosenFile() — and
      // method-switching deliberately preserves the chosen file. Without also checking method(),
      // the signal stays true after switching to paste, enabling a required field that the
      // template never renders in paste mode — permanently deadlocking submit() with zero
      // feedback, since markAllAsTouched() has nothing in the DOM to show an error on.
      await setup("bitwarden", ClientType.Web);
      await chooseProtectedFileAndContinue();
      expect(component().needsFilePassword()).toBe(true);

      component().formGroup.controls.method.setValue("paste");
      component().formGroup.controls.fileContents.setValue(passwordProtected);
      fixture.detectChanges();

      expect(component().needsFilePassword()).toBe(false);
      expect(component().formGroup.controls.filePassword.disabled).toBe(true);
      expect(component().formGroup.valid).toBe(true);
    });
  });

  describe("changing importType on a live instance", () => {
    it("resets the manual footer override, the direct sub-step, and every form value to a new vendor's defaults", async () => {
      await setup("keeper", ClientType.Desktop);
      component().toggleToManual();
      component().formGroup.controls.method.setValue("paste");
      component().formGroup.controls.fileContents.setValue("some pasted content");
      fixture.detectChanges();
      expect(component().primaryMode()).toBe("manual");

      fixture.componentRef.setInput("importType", "dashlane");
      fixture.detectChanges();

      expect(component()["primaryModeOverride"]()).toBeUndefined();
      expect(component().directStep()).toBe("intro");
      expect(component().formGroup.controls.fileContents.value).toBe("");
      expect(component().formGroup.controls.method.value).toBe("file");
    });

    it("seeds formatChoice when switching live into an always-prompt vendor, surviving the same-flush vendor-reset", async () => {
      // Both effects dirty on the same importType() change — the seed must run after the reset.
      await setup("dashlane", ClientType.Web);
      fixture.detectChanges();
      expect(component().formGroup.controls.formatChoice.value).toBeNull();

      fixture.componentRef.setInput("importType", "keepass");
      fixture.detectChanges();

      expect(component().formGroup.controls.formatChoice.value).toBe("keepasskdbx");
      expect(component().formGroup.controls.formatChoice.valid).toBe(true);
      expect(component().resolvedFormat()).toBe("keepasskdbx");
    });

    it("does not leak the previous vendor's chromium availability onto a new vendor via a stale capabilities emission", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      await setup("chromecsv", ClientType.Desktop);
      expect(component().primaryMode()).toBe("chromium");

      fixture.componentRef.setInput("importType", "dashlane");
      fixture.detectChanges();

      expect(component().isChromiumAvailable()).toBe(false);
      expect(component().primaryMode()).toBe("manual");
    });

    it("does not carry a Keeper email into a LastPass credentials screen after switching vendors", async () => {
      await setup("keeper", ClientType.Desktop);
      component().continueFromIntro();
      component().formGroup.controls.keeperEmail.setValue("someone@example.com");
      fixture.detectChanges();

      fixture.componentRef.setInput("importType", "lastpasscsv");
      fixture.detectChanges();

      expect(component().formGroup.controls.keeperEmail.value).toBe("");
      expect(component().directStep()).toBe("intro");
    });

    it("does not throw or freeze the component when init() rejects", async () => {
      importMetadataService.init.mockReset();
      importMetadataService.init.mockRejectedValue(new Error("native module unavailable"));

      await setup("chromecsv", ClientType.Desktop);

      expect(component().primaryMode()).toBe("manual");
      expect(component().capabilitiesPending()).toBe(false);
      expect(byId("importer-controls_radio_file")).toBeTruthy();
      expect(byId("importer-controls_button_continue")).toBeTruthy();
    });
  });

  describe("outputs", () => {
    it("emits back from step 2's first page", async () => {
      await setup("keeper", ClientType.Desktop);
      const backSpy = jest.fn();
      component().back.subscribe(backSpy);

      component().onBack();

      expect(backSpy).toHaveBeenCalledTimes(1);
    });

    it("shows a fresh step 2 instead of leaving when Back is pressed on the credentials page", async () => {
      await setup("keeper", ClientType.Desktop);
      const backSpy = jest.fn();
      component().back.subscribe(backSpy);
      component().continueFromIntro();
      component().formGroup.controls.keeperEmail.setValue("user@example.com");

      component().onBack();

      expect(backSpy).not.toHaveBeenCalled();
      expect(component().directStep()).toBe("intro");
      expect(component().formGroup.controls.keeperEmail.value).toBe("");

      component().onBack();
      expect(backSpy).toHaveBeenCalledTimes(1);
    });

    it("shows a fresh step 2 when Back is pressed after Import manually instead", async () => {
      await setup("keeper", ClientType.Desktop);
      const backSpy = jest.fn();
      component().back.subscribe(backSpy);
      component().toggleToManual();
      expect(component().primaryMode()).toBe("manual");

      component().onBack();

      expect(backSpy).not.toHaveBeenCalled();
      expect(component().primaryMode()).toBe("direct");
      expect(component().directStep()).toBe("intro");

      component().onBack();
      expect(backSpy).toHaveBeenCalledTimes(1);
    });

    it("emits continue once a real import actually completes successfully", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(continueSpy).toHaveBeenCalledTimes(1);
      expect(logService.warning).not.toHaveBeenCalled();
      expect(logService.error).not.toHaveBeenCalled();
    });

    it("still emits continue — and logs, rather than throws — when the post-import sync throws", async () => {
      // The import already succeeded — a sync hiccup shouldn't block navigation or scare the user.
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());
      syncService.fullSync.mockRejectedValue(new Error("network down"));
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(continueSpy).toHaveBeenCalledTimes(1);
      expect(logService.error).toHaveBeenCalledWith(
        "Post-import sync failed:",
        expect.objectContaining({ message: "network down" }),
      );
    });

    it("still emits continue — and logs — when the post-import sync merely resolves false (the real failure shape: fullSync(true) doesn't set allowThrowOnError, so an ordinary sync failure resolves false rather than throwing)", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());
      syncService.fullSync.mockResolvedValue(false);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(continueSpy).toHaveBeenCalledTimes(1);
      expect(logService.warning).toHaveBeenCalledWith("Post-import sync did not complete");
    });

    it("does not emit continue — and shows a 'pasteContentRequired' toast, not 'select a file' — when Continue is clicked with nothing pasted", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(continueSpy).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error", message: "pasteContentRequired" }),
      );
    });

    it("shows a 'select a file' toast in file mode when nothing is chosen (defensive — submit()'s required validator blocks this in the real UI)", async () => {
      await setup("dashlane", ClientType.Web);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(continueSpy).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error", message: "selectFile" }),
      );
    });

    it("resolves an always-prompt vendor's csv file from the seeded selection, so there is no 'select a format' case", async () => {
      await setup("1password", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      fixture.detectChanges();

      expect(component().resolvedFormat()).toBe("1password1pux");
    });

    it("shows a 'selectFileUnsupportedType' toast, not the generic 'select a file', when a chosen file's extension isn't accepted for this vendor", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue({ name: "export.pdf" } as File);
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(continueSpy).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error", message: "selectFileUnsupportedType" }),
      );
    });

    it("shows the error dialog with errorReadingFile — not a 'select a file' toast — when a chosen file can't be read", async () => {
      // A real File, not a {name} stand-in, so JSZip genuinely fails to parse it.
      await setup("1password", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["not a zip"], "export.1pux"));
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(continueSpy).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: "selectFile" }),
      );
      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.objectContaining({ data: expect.objectContaining({ message: "errorReadingFile" }) }),
      );
    });

    it("shows the empty-file toast — not a 'select a file' toast or the dialog — when a chosen file reads successfully but yields no usable content", async () => {
      // A successful-but-empty read must not be conflated with "no file chosen at all".
      await setup("lastpasscsv", ClientType.Web);
      component().formGroup.controls.file.setValue(
        new File(["<html><body><pre></pre></body></html>"], "export.html", { type: "text/html" }),
      );
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(continueSpy).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: "selectFile" }),
      );
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error", message: "importFileEmpty" }),
      );
      expect(dialogService.open).not.toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.anything(),
      );
    });

    it("emits continue when the real Continue button is clicked outside the direct-intro sub-step", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      byId("importer-controls_button_continue").nativeElement.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("also submits via the form's native submit event, not just a button click — e.g. pressing Enter in a field", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      fixture.debugElement
        .query(By.css("form"))
        .nativeElement.dispatchEvent(new Event("submit", { cancelable: true }));
      fixture.detectChanges();
      await fixture.whenStable();

      expect(continueSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("the copy on the manual step, as in the Figma frames", () => {
    it("names the subtitle, the paste option and the pasted text's label, not the old ones", async () => {
      await setup("1password", ClientType.Web);
      const text = () => fixture.nativeElement.textContent as string;

      expect(text()).toContain("importDataManualSubtitleV2");
      expect(text()).toContain("importPasteContent");
      expect(text()).not.toContain("importDataManualSubtitle ");
      expect(text()).not.toContain("pasteAsPlainText");

      component().formGroup.controls.method.setValue("paste");
      fixture.detectChanges();

      expect(text()).toContain("importFileLabel");
      expect(text()).not.toContain("plainText");
    });
  });

  describe("import errors with a place of their own", () => {
    const chooseCsv = async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      fixture.detectChanges();
      importService.getImporter.mockReturnValue({} as any);
    };
    const rejectWith = (errorKey: ImportResultErrorKey) =>
      importService.import.mockRejectedValue(new ImportResultError("raw importer text", errorKey));
    const noDialog = () =>
      expect(dialogService.open).not.toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.anything(),
      );

    it.each([
      [ImportResultErrorKey.NothingImported, "importFileEmpty"],
      [ImportResultErrorKey.EncryptedUnsupported, "unsupportedEncryptedImport"],
      [ImportResultErrorKey.TooMuchData, "importTooMuchData"],
    ])("shows a danger toast for %s and stays on the step", async (errorKey, message) => {
      await chooseCsv();
      rejectWith(errorKey);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: undefined,
        message,
      });
      noDialog();
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it.each([
      [ImportResultErrorKey.InvalidFormat, "importDataFormatInvalid"],
      [ImportResultErrorKey.InvalidStructure, "importFileStructureInvalid"],
    ])("shows %s inline on the chosen file, which stays chosen", async (errorKey, message) => {
      await chooseCsv();
      rejectWith(errorKey);
      const chosen = component().formGroup.controls.file.value;
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();
      fixture.detectChanges();

      expect(component().formGroup.controls.file.getError("importContent").message).toBe(message);
      expect(component().formGroup.controls.file.touched).toBe(true);
      expect(component().formGroup.controls.file.value).toBe(chosen);
      expect(
        byId("importer-controls_input_file").query(By.css("bit-error")).nativeElement.textContent,
      ).toContain(message);
      noDialog();
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("shows the format error inline on the pasted text, which stays", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.method.setValue("paste");
      component().formGroup.controls.fileContents.setValue("a,b");
      fixture.detectChanges();
      importService.getImporter.mockReturnValue({} as any);
      rejectWith(ImportResultErrorKey.InvalidFormat);

      await component().onContinue();
      fixture.detectChanges();

      expect(component().formGroup.controls.fileContents.getError("importContent").message).toBe(
        "importDataFormatInvalid",
      );
      expect(component().formGroup.controls.fileContents.value).toBe("a,b");
      noDialog();
    });

    it("clears the inline error as soon as the pasted text changes", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.method.setValue("paste");
      component().formGroup.controls.fileContents.setValue("a,b");
      fixture.detectChanges();
      importService.getImporter.mockReturnValue({} as any);
      rejectWith(ImportResultErrorKey.InvalidFormat);
      await component().onContinue();
      expect(component().formGroup.controls.fileContents.invalid).toBe(true);

      component().formGroup.controls.fileContents.setValue("a,b\n1,2");

      expect(component().formGroup.controls.fileContents.errors).toBeNull();
    });

    it.each(["file", "paste"] as const)(
      "shows the encrypted-files toast, without parsing, when a Bitwarden encrypted export is imported from another source (%s)",
      async (method) => {
        const encrypted = JSON.stringify({
          encrypted: true,
          encKeyValidation_DO_NOT_EDIT: "enc-key-validation",
          items: [],
        });
        await setup("dashlane", ClientType.Web);
        if (method === "paste") {
          component().formGroup.controls.method.setValue("paste");
          component().formGroup.controls.fileContents.setValue(encrypted);
        } else {
          component().formGroup.controls.file.setValue(new File([encrypted], "export.json"));
        }
        fixture.detectChanges();
        importService.getImporter.mockReturnValue({} as any);
        const continueSpy = jest.fn();
        component().continue.subscribe(continueSpy);

        await component().onContinue();

        expect(toastService.showToast).toHaveBeenCalledWith({
          variant: "error",
          title: undefined,
          message: "unsupportedEncryptedImport",
        });
        expect(importService.import).not.toHaveBeenCalled();
        noDialog();
        expect(continueSpy).not.toHaveBeenCalled();
      },
    );

    it("does not treat a JSON export that merely says encrypted as a Bitwarden encrypted export", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(
        new File([JSON.stringify({ encrypted: false, items: [] })], "export.json"),
      );
      fixture.detectChanges();
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());

      await component().onContinue();

      expect(importService.import).toHaveBeenCalled();
    });

    it("clears the inline error as soon as another file is chosen", async () => {
      await chooseCsv();
      rejectWith(ImportResultErrorKey.InvalidStructure);
      await component().onContinue();
      expect(component().formGroup.controls.file.invalid).toBe(true);

      component().formGroup.controls.file.setValue(new File(["a,b"], "other.csv"));

      expect(component().formGroup.controls.file.errors).toBeNull();
    });

    it("still opens the error dialog for an error with no key", async () => {
      await chooseCsv();
      importService.import.mockRejectedValue(new ImportResultError("raw importer text"));

      await component().onContinue();

      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.objectContaining({
          data: expect.objectContaining({ message: "raw importer text" }),
        }),
      );
    });

    it("keeps Continue disabled while the chosen file's type is not supported, and enables it for a valid file", async () => {
      await setup("1password", ClientType.Web);
      const continueDisabled = () => {
        const button = byId("importer-controls_button_continue").nativeElement as HTMLButtonElement;
        return button.disabled || button.getAttribute("aria-disabled") === "true";
      };

      component().formGroup.controls.file.setValue({ name: "export.png" } as File);
      fixture.detectChanges();
      expect(component().continueBlocked()).toBe(true);
      expect(continueDisabled()).toBe(true);

      component().formGroup.controls.file.setValue({ name: "export.1pux" } as File);
      fixture.detectChanges();
      expect(component().continueBlocked()).toBe(false);
      expect(continueDisabled()).toBe(false);
    });
  });

  describe("after the location step hands a KeePass import back", () => {
    const handBack = (error: FileStepReturn["error"], keyFile = true) => {
      const returned: FileStepReturn = {
        format: "keepasskdbx",
        file: { name: "db.kdbx", bytes: new Uint8Array([1, 2, 3]) },
        password: "wrong",
        keyFile: keyFile ? { name: "my.key", bytes: new Uint8Array([9, 8]) } : null,
        error,
      };
      stagingService.returnToFileStep(returned);
      return returned;
    };
    const settleRestore = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it.each([
      [
        "file",
        { field: "file" as const, messageKey: "importFileStructureInvalid" },
        "importContent",
      ],
      [
        "kdbxPassword",
        { field: "kdbxPassword" as const, messageKey: "kdbxPasswordInvalidV2" },
        "kdbxPasswordInvalid",
      ],
    ])(
      "restores the file, format, password and key file, and shows the error on the %s field",
      async (field, error, errorKey) => {
        const returned = handBack(error);

        await setup("keepass", ClientType.Web);
        await settleRestore();

        const controls = component().formGroup.controls;
        expect(controls.file.value?.name).toBe("db.kdbx");
        expect(controls.file.value?.size).toBe(3);
        expect(controls.formatChoice.value).toBe("keepasskdbx");
        expect(controls.kdbxPassword.value).toBe("wrong");
        expect(controls.keyFile.value?.name).toBe("my.key");
        expect(controls.keyFile.value?.size).toBe(2);
        const shown = controls[field as "file" | "kdbxPassword"];
        expect(shown.getError(errorKey).message).toBe(error.messageKey);
        expect(shown.touched).toBe(true);
        // Taken once, and the held bytes are zeroed.
        expect(stagingService.takeFileStepReturn()).toBeUndefined();
        expect([...returned.file.bytes]).toEqual([0, 0, 0]);
        expect([...returned.keyFile!.bytes]).toEqual([0, 0]);
      },
    );

    it("clears the error when the password is changed", async () => {
      handBack({ field: "kdbxPassword", messageKey: "kdbxPasswordInvalidV2" });
      await setup("keepass", ClientType.Web);
      await settleRestore();

      component().formGroup.controls.kdbxPassword.setValue("right");

      expect(
        component().formGroup.controls.kdbxPassword.getError("kdbxPasswordInvalid"),
      ).toBeNull();
    });

    it("clears the password error when the key file is changed, though the password is not", async () => {
      handBack({ field: "kdbxPassword", messageKey: "kdbxPasswordInvalidV2" });
      await setup("keepass", ClientType.Web);
      await settleRestore();
      expect(
        component().formGroup.controls.kdbxPassword.getError("kdbxPasswordInvalid"),
      ).not.toBeNull();

      component().formGroup.controls.keyFile.setValue(new File(["other"], "other.key"));

      expect(
        component().formGroup.controls.kdbxPassword.getError("kdbxPasswordInvalid"),
      ).toBeNull();
      expect(component().formGroup.controls.kdbxPassword.value).toBe("wrong");
    });

    it("keeps the error through a change of format, and clears it when another file is chosen", async () => {
      handBack({ field: "file", messageKey: "importFileStructureInvalid" }, false);
      await setup("keepass", ClientType.Web);
      await settleRestore();
      const controls = component().formGroup.controls;

      controls.formatChoice.setValue("keepass2xml");
      controls.formatChoice.setValue("keepasskdbx");
      fixture.detectChanges();
      expect(controls.file.getError("importContent")).not.toBeNull();

      controls.file.setValue(new File(["x"], "other.kdbx"));
      expect(controls.file.getError("importContent")).toBeNull();
    });

    it("restores nothing, and zeroes what was held, for a source that does not offer the format", async () => {
      const returned = handBack({ field: "file", messageKey: "importFileStructureInvalid" });

      await setup("dashlane", ClientType.Web);
      await settleRestore();

      expect(component().formGroup.controls.file.value).toBeNull();
      expect(component().formGroup.controls.kdbxPassword.value).toBe("");
      expect([...returned.file.bytes]).toEqual([0, 0, 0]);
    });

    it("does nothing when nothing was handed back", async () => {
      await setup("keepass", ClientType.Web);
      await settleRestore();

      expect(component().formGroup.controls.file.value).toBeNull();
    });
  });

  describe("executing the import", () => {
    it("blocks the import and shows a toast when the personal ownership policy applies, without calling any import service", async () => {
      policyService.policyAppliesToUser$.mockReturnValue(of(true));
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "personalOwnershipPolicyInEffectImports" }),
      );
      expect(importService.getImporter).not.toHaveBeenCalled();
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("picks up the policy check from a stream that only emits once, proving it's subscribed from construction, not cold-subscribed inside onContinue()", async () => {
      // A Subject never replays to a late subscriber — if onContinue() subscribed fresh here
      // instead of reading an already-warm signal, this emission would be missed entirely and
      // the real bug (Continue spins forever, since nothing ever emits again) would reproduce.
      const policyApplies$ = new Subject<boolean>();
      policyService.policyAppliesToUser$.mockReturnValue(policyApplies$);
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));

      policyApplies$.next(true);
      fixture.detectChanges();

      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);
      await component().onContinue();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "personalOwnershipPolicyInEffectImports" }),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("blocks submit() and disables Continue while the policy check hasn't resolved yet, rather than defaulting to 'not blocked'", async () => {
      const policyApplies$ = new Subject<boolean>();
      policyService.policyAppliesToUser$.mockReturnValue(policyApplies$);
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      fixture.detectChanges();

      expect(component().personalOwnershipPolicyPending()).toBe(true);
      expect(
        byId("importer-controls_button_continue").nativeElement.getAttribute("aria-disabled"),
      ).toBe("true");

      await component().submit();

      expect(importService.getImporter).not.toHaveBeenCalled();

      policyApplies$.next(false);
      fixture.detectChanges();

      expect(component().personalOwnershipPolicyPending()).toBe(false);
      expect(
        byId("importer-controls_button_continue").nativeElement.getAttribute("aria-disabled"),
      ).not.toBe("true");

      // Proves the gate actually unblocks, not just that the signal/attribute look right.
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());
      await component().submit();

      expect(importService.getImporter).toHaveBeenCalled();
    });

    it("fails closed, not open, for a null account at mount (no logged-in user to check a policy against)", async () => {
      // A null account is a recognized, handled state (not a thrown error) — blocking (fail
      // closed) is still the safe default for a security gate, with an honest "something is
      // unresolved" message rather than falsely blaming the org policy.
      accountService.activeAccount$ = of(null as unknown as Account);
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      fixture.detectChanges();

      expect(component().personalOwnershipPolicyPending()).toBe(false);

      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);
      await component().onContinue();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "errorOccurred" }),
      );
      expect(importService.getImporter).not.toHaveBeenCalled();
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("fails closed, with an honest message (not the policy message), when policyAppliesToUser$ itself errors", async () => {
      policyService.policyAppliesToUser$.mockReturnValue(throwError(() => new Error("boom")));
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      fixture.detectChanges();

      await component().onContinue();

      expect(logService.error).toHaveBeenCalledWith(
        "Error checking personal ownership policy:",
        expect.anything(),
      );
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "errorOccurred" }),
      );
      expect(importService.getImporter).not.toHaveBeenCalled();
    });

    it("recovers once a real account re-emits after going null mid-session, instead of staying blocked forever", async () => {
      // The realistic shape the fix targets: a logout/account-switch while mounted (account goes
      // null, then a real account follows) must not be a dead end — the old design's catchError
      // sat on the outer pipe, so once it fired, the subscription was gone for good and a later
      // valid account would never be seen again.
      const activeAccount$ = new Subject<Account>();
      accountService.activeAccount$ = activeAccount$;
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));

      activeAccount$.next({ id: "test-user-id" } as unknown as Account);
      fixture.detectChanges();
      expect(component().personalOwnershipPolicyPending()).toBe(false);

      activeAccount$.next(null as unknown as Account);
      fixture.detectChanges();

      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);
      await component().onContinue();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "errorOccurred" }),
      );
      expect(importService.getImporter).not.toHaveBeenCalled();
      expect(continueSpy).not.toHaveBeenCalled();

      // Login completes / account switch resolves: a real account re-emits.
      activeAccount$.next({ id: "test-user-id-2" } as unknown as Account);
      fixture.detectChanges();

      expect(component().personalOwnershipPolicyPending()).toBe(false);
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());
      await component().onContinue();

      expect(importService.getImporter).toHaveBeenCalled();
      expect(continueSpy).toHaveBeenCalled();
    });

    it("opens the generic error dialog and does not emit continue when the import throws", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockRejectedValue(new Error("server rejected the import"));
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.objectContaining({ data: expect.any(Error) }),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("opens the skipped-items dialog, not the success dialog, when the import partially succeeds", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      const result = new ImportResult();
      result.errors = [{ id: "row-2", reason: "error" } as any];
      importService.import.mockResolvedValue(result);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(dialogService.open).toHaveBeenCalledWith(
        ImportSkippedItemsDialogComponent,
        expect.objectContaining({ data: { errors: result.errors } }),
      );
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("does not attempt an SDK import when the kdbx master password is empty, but does once it's entered", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({
        name: "export.kdbx",
        arrayBuffer: () => Promise.resolve(kdbxHeader()),
      } as unknown as File);
      fixture.detectChanges();

      await component().submit();
      expect(importService.importWithSdk).not.toHaveBeenCalled();

      component().formGroup.controls.kdbxPassword.setValue("hunter2");
      importService.importWithSdk.mockResolvedValue({ ciphers: [], folders: 0, collections: 0 });

      await component().submit();
      expect(importService.importWithSdk).toHaveBeenCalledWith(
        "keepasskdbx",
        expect.any(Uint8Array),
        { kind: "passwordWithKeyFile", password: "hunter2", keyFile: null },
        undefined,
        undefined,
        false,
      );
    });

    it("throws instead of silently cancelling when an SDK format declares an unrecognized credential kind", async () => {
      // A future SDK importer declaring an unhandled credential kind must fail loudly, not no-op.
      const realGetImportOption = importService.getImportOption.getMockImplementation();
      importService.getImportOption.mockImplementation((id) =>
        id === "keepasskdbx"
          ? buildOption({
              id: "keepasskdbx",
              name: "KeePass (kdbx)",
              acceptedFileTypes: ["kdbx"],
              pasteFormats: [],
              sdk: { fileTypes: ["kdbx"], credentialKind: "somethingNew" as CredentialKind },
            })
          : realGetImportOption?.(id),
      );
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({
        name: "export.kdbx",
        arrayBuffer: () => Promise.resolve(kdbxHeader()),
      } as unknown as File);
      component().formGroup.controls.kdbxPassword.setValue("hunter2");
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.anything(),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("runs a kdbx import through the SDK path, not the generic importer path", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({
        name: "export.kdbx",
        arrayBuffer: () => Promise.resolve(kdbxHeader()),
      } as unknown as File);
      component().formGroup.controls.kdbxPassword.setValue("hunter2");
      importService.importWithSdk.mockResolvedValue({
        ciphers: [{ type: CipherType.Login, count: 2 }],
        folders: 0,
        collections: 0,
      });
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(importService.importWithSdk).toHaveBeenCalledWith(
        "keepasskdbx",
        expect.any(Uint8Array),
        { kind: "passwordWithKeyFile", password: "hunter2", keyFile: null },
        undefined,
        undefined,
        false,
      );
      expect(importService.getImporter).not.toHaveBeenCalled();
      expect(continueSpy).toHaveBeenCalledTimes(1);
      expect(dialogService.open).toHaveBeenCalledWith(
        ImportConfirmationDialogComponent,
        expect.objectContaining({
          data: {
            summary: { total: 2, rows: [{ icon: "globe", labelKey: "typeLogin", count: 2 }] },
            importedFile: { name: "export.kdbx" },
          },
        }),
      );
    });

    it("credits the result to the account active when Continue was pressed, even if the account changes while it runs", async () => {
      const account$ = new BehaviorSubject({ id: "test-user-id" } as unknown as Account);
      accountService.activeAccount$ = account$;
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({
        name: "export.kdbx",
        arrayBuffer: () => Promise.resolve(kdbxHeader()),
      } as unknown as File);
      component().formGroup.controls.kdbxPassword.setValue("hunter2");
      importService.importWithSdk.mockImplementation(() => {
        account$.next({ id: "other-user-id" } as unknown as Account);
        return Promise.resolve({
          ciphers: [{ type: CipherType.Login, count: 1 }],
          folders: 0,
          collections: 0,
        });
      });
      const present = jest.spyOn(DialogImportOutcomePresenter.prototype, "present");

      await component().onContinue();

      expect(present).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ userId: "test-user-id" }),
      );
    });

    it("maps an SDK error with another key through sdkErrorMessageKey instead of showing the raw SDK message", async () => {
      // A key that is not one of the kdbx failures goes through the generic dialog.
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({
        name: "export.kdbx",
        arrayBuffer: () => Promise.resolve(kdbxHeader()),
      } as unknown as File);
      component().formGroup.controls.kdbxPassword.setValue("some-password");
      importService.importWithSdk.mockRejectedValue(new Error("raw sdk error"));
      importService.sdkErrorMessageKey.mockReturnValue("someOtherKey");
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(importService.sdkErrorMessageKey).toHaveBeenCalledWith(
        "keepasskdbx",
        expect.any(Error),
      );
      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.objectContaining({
          data: expect.objectContaining({ message: "someOtherKey" }),
        }),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    describe("KeePass failures shown inline", () => {
      const chooseKdbx = async (bytes: ArrayBufferLike = kdbxHeader(), size?: number) => {
        await setup("keepass", ClientType.Web);
        const file = {
          name: "export.kdbx",
          size,
          arrayBuffer: () => Promise.resolve(bytes),
        } as unknown as File;
        component().formGroup.controls.file.setValue(file);
        component().formGroup.controls.kdbxPassword.setValue("some-password");
        fixture.detectChanges();
        return file;
      };
      const fileMessage = () => component().formGroup.controls.file.getError("importContent");
      const noDialog = () =>
        expect(dialogService.open).not.toHaveBeenCalledWith(
          ImportErrorDialogComponent,
          expect.anything(),
        );

      it.each([
        ["kdbxWrongFileType", "fileTypeNotSupportedV2"],
        ["kdbxCorruptOrOutdated", "importFileStructureInvalid"],
        ["kdbxFileTooLarge", "kdbxFileTooLarge"],
      ])("shows %s on the file field with the message %s", async (sdkKey, message) => {
        await chooseKdbx();
        importService.importWithSdk.mockRejectedValue(new Error("raw sdk error"));
        importService.sdkErrorMessageKey.mockReturnValue(sdkKey);
        const continueSpy = jest.fn();
        component().continue.subscribe(continueSpy);

        await component().onContinue();
        fixture.detectChanges();

        expect(fileMessage().message).toBe(message);
        expect(component().formGroup.controls.file.touched).toBe(true);
        noDialog();
        expect(continueSpy).not.toHaveBeenCalled();
      });

      it("clears a wrong-credentials error when a key file is added, though the password is unchanged", async () => {
        await chooseKdbx();
        importService.importWithSdk.mockRejectedValue(new Error("raw sdk error"));
        importService.sdkErrorMessageKey.mockReturnValue("invalidFilePassword");
        await component().onContinue();
        const password = component().formGroup.controls.kdbxPassword;
        expect(password.getError("kdbxPasswordInvalid")).not.toBeNull();
        expect(component().formGroup.invalid).toBe(true);

        component().formGroup.controls.keyFile.setValue(new File(["k"], "my.key"));

        expect(password.getError("kdbxPasswordInvalid")).toBeNull();
        expect(password.value).toBe("some-password");
      });

      it("keeps a wrong-credentials error while neither the password nor the key file changes", async () => {
        await chooseKdbx();
        importService.importWithSdk.mockRejectedValue(new Error("raw sdk error"));
        importService.sdkErrorMessageKey.mockReturnValue("invalidFilePassword");
        await component().onContinue();

        component().formGroup.controls.kdbxPassword.updateValueAndValidity();

        expect(
          component().formGroup.controls.kdbxPassword.getError("kdbxPasswordInvalid"),
        ).not.toBeNull();
      });

      it("keeps the SDK's error through a change of format, and clears it when another file is chosen", async () => {
        await chooseKdbx();
        importService.importWithSdk.mockRejectedValue(new Error("raw sdk error"));
        importService.sdkErrorMessageKey.mockReturnValue("kdbxCorruptOrOutdated");
        await component().onContinue();

        component().formGroup.controls.formatChoice.setValue("keepass2xml");
        component().formGroup.controls.formatChoice.setValue("keepasskdbx");
        fixture.detectChanges();
        expect(fileMessage()).not.toBeNull();

        component().formGroup.controls.file.setValue({
          name: "other.kdbx",
          arrayBuffer: () => Promise.resolve(kdbxHeader()),
        } as unknown as File);
        expect(component().formGroup.controls.file.getError("importContent")).toBeNull();
      });

      it("rejects a file that is not a KeePass database before asking the SDK", async () => {
        await chooseKdbx(new TextEncoder().encode("just some text").buffer);
        const t = jest.spyOn(TestBed.inject(I18nService), "t");

        await component().onContinue();

        expect(importService.importWithSdk).not.toHaveBeenCalled();
        expect(fileMessage().message).toBe("fileTypeNotSupportedV2");
        expect(t).toHaveBeenCalledWith("fileTypeNotSupportedV2", ".kdbx");
        noDialog();
      });

      it("rejects a file over 10 MiB without reading it or asking the SDK", async () => {
        await chooseKdbx(kdbxHeader(), 10 * 1024 * 1024 + 1);

        await component().onContinue();

        expect(importService.importWithSdk).not.toHaveBeenCalled();
        expect(fileMessage().message).toBe("kdbxFileTooLarge");
        noDialog();
      });

      it("accepts a file of exactly 10 MiB", async () => {
        await chooseKdbx(kdbxHeader(), 10 * 1024 * 1024);
        importService.importWithSdk.mockResolvedValue({
          ciphers: [{ type: 1, count: 1 }],
          folders: 0,
          collections: 0,
        });

        await component().onContinue();

        expect(importService.importWithSdk).toHaveBeenCalled();
      });

      it("does not show the empty-file toast when the SDK imports only collections", async () => {
        await chooseKdbx();
        importService.importWithSdk.mockResolvedValue({ ciphers: [], folders: 0, collections: 2 });

        await component().onContinue();

        expect(toastService.showToast).not.toHaveBeenCalledWith(
          expect.objectContaining({ message: "importFileEmpty" }),
        );
      });

      it("shows the empty-file toast when the SDK imports nothing", async () => {
        await chooseKdbx();
        importService.importWithSdk.mockResolvedValue({ ciphers: [], folders: 0, collections: 0 });
        const continueSpy = jest.fn();
        component().continue.subscribe(continueSpy);

        await component().onContinue();

        expect(toastService.showToast).toHaveBeenCalledWith({
          variant: "error",
          title: undefined,
          message: "importFileEmpty",
        });
        noDialog();
        expect(continueSpy).not.toHaveBeenCalled();
      });
    });

    it("shows an inline error on the kdbx password field, not the generic dialog, when the kdbx password is wrong", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({
        name: "export.kdbx",
        arrayBuffer: () => Promise.resolve(kdbxHeader()),
      } as unknown as File);
      component().formGroup.controls.kdbxPassword.setValue("wrong-password");
      importService.importWithSdk.mockRejectedValue(new Error("raw sdk error"));
      importService.sdkErrorMessageKey.mockReturnValue("invalidFilePassword");
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(
        component().formGroup.controls.kdbxPassword.getError("kdbxPasswordInvalid").message,
      ).toBe("kdbxPasswordInvalidV2");
      expect(dialogService.open).not.toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.anything(),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("shows the empty-file toast — not a 'select a file' toast or the dialog — instead of submitting a zero-byte kdbx file to the SDK", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({
        name: "export.kdbx",
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      } as unknown as File);
      component().formGroup.controls.kdbxPassword.setValue("hunter2");
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(importService.importWithSdk).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: "selectFile" }),
      );
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error", message: "importFileEmpty" }),
      );
      expect(dialogService.open).not.toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.anything(),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("throws instead of silently falling through to a manual import when a direct-eligible vendor has no wired-up handler", async () => {
      // A direct-eligible vendor with no wired-up handler must fail loudly, not dead-end silently.
      importService.getImportOption.mockImplementation((id) =>
        id === "dashlane"
          ? buildOption({
              id: "dashlane",
              name: "Dashlane",
              hasDirectImporter: true,
              isBrowser: false,
            })
          : undefined,
      );
      await setup("dashlane", ClientType.Desktop);
      expect(component().primaryMode()).toBe("direct");
      component().continueFromIntro();
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.anything(),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("runs a real Keeper direct login and import when no records fail", async () => {
      await setup("keeper", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      component().formGroup.controls.keeperEmail.setValue("user@example.com");
      const result = new ImportResult();
      keeperDirectImportService.handleImport.mockResolvedValue({ result, errors: [] });
      importService.importImportResult.mockResolvedValue(result);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(keeperDirectImportService.handleImport).toHaveBeenCalledWith(
        "user@example.com",
        expect.anything(),
        expect.anything(),
      );
      expect(importService.importImportResult).toHaveBeenCalledWith(
        result,
        undefined,
        undefined,
        false,
      );
      // A direct import has no file to delete, so no tip.
      expect(dialogService.open).toHaveBeenCalledWith(
        ImportConfirmationDialogComponent,
        expect.objectContaining({
          data: { summary: { total: 0, rows: [] }, importedFile: undefined },
        }),
      );
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("runs a Keeper direct import when ImportUpgradeServiceAbstraction is only provided on the component, as the apps do", async () => {
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);
      await TestBed.configureTestingModule({
        imports: [ImportControlsComponent],
        providers: baseProviders().filter((p) => p.provide !== ImportUpgradeServiceAbstraction),
      })
        .overrideComponent(ImportControlsComponent, {
          add: {
            providers: [{ provide: ImportUpgradeServiceAbstraction, useValue: importService }],
          },
        })
        .compileComponents();
      fixture = TestBed.createComponent(ImportControlsComponent);
      fixture.componentRef.setInput("importType", "keeper");
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      component().continueFromIntro();
      fixture.detectChanges();
      component().formGroup.controls.keeperEmail.setValue("user@example.com");
      const result = new ImportResult();
      keeperDirectImportService.handleImport.mockResolvedValue({ result, errors: [] });
      importService.importImportResult.mockResolvedValue(result);

      await component().onContinue();

      expect(importService.importImportResult).toHaveBeenCalledWith(
        result,
        undefined,
        undefined,
        false,
      );
    });

    it("surfaces a Keeper login failure as an inline email field error, not the generic error dialog", async () => {
      await setup("keeper", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      component().formGroup.controls.keeperEmail.setValue("user@example.com");
      keeperDirectImportService.handleImport.mockRejectedValue(
        new KeeperAuthError(KeeperAuthErrorCode.MfaFailed, "mfa failed"),
      );
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(component().formGroup.controls.keeperEmail.errors).toEqual({
        errors: { message: "multifactorAuthenticationFailedV2" },
      });
      expect(dialogService.open).not.toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.anything(),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("does not attempt a Keeper login when the email field is genuinely empty", async () => {
      // updateValueAndValidity() clears the manual error but still re-runs real validators.
      await setup("keeper", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().submit();

      expect(keeperDirectImportService.handleImport).not.toHaveBeenCalled();
      expect(component().formGroup.controls.keeperEmail.touched).toBe(true);
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("recovers on a retry after a Keeper login failure, instead of leaving submit() permanently blocked", async () => {
      // Without clearing the manual error up front, every later submit() would no-op forever.
      await setup("keeper", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      component().formGroup.controls.keeperEmail.setValue("user@example.com");
      keeperDirectImportService.handleImport.mockRejectedValueOnce(
        new KeeperAuthError(KeeperAuthErrorCode.MfaFailed, "mfa failed"),
      );
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().submit();
      await component().keeperLogin();
      expect(continueSpy).not.toHaveBeenCalled();

      const result = new ImportResult();
      keeperDirectImportService.handleImport.mockResolvedValueOnce({ result, errors: [] });
      importService.importImportResult.mockResolvedValue(result);

      await component().submit();
      await component().keeperLogin();

      expect(keeperDirectImportService.handleImport).toHaveBeenCalledTimes(2);
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("does not import when the Keeper partial-import confirmation dialog is dismissed", async () => {
      await setup("keeper", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      component().formGroup.controls.keeperEmail.setValue("user@example.com");
      const result = new ImportResult();
      result.ciphers = [{} as any];
      keeperDirectImportService.handleImport.mockResolvedValue({
        result,
        errors: [{ id: "row-1", reason: "error" } as any],
      });
      dialogService.open.mockReturnValue({ closed: of(false) } as any);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(importService.importImportResult).not.toHaveBeenCalled();
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("imports the confirmed partial result when the Keeper confirmation dialog is accepted", async () => {
      await setup("keeper", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      component().formGroup.controls.keeperEmail.setValue("user@example.com");
      const result = new ImportResult();
      result.ciphers = [{} as any];
      keeperDirectImportService.handleImport.mockResolvedValue({
        result,
        errors: [{ id: "row-1", reason: "error" } as any],
      });
      dialogService.open.mockReturnValue({ closed: of(true) } as any);
      importService.importImportResult.mockResolvedValue(result);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(importService.importImportResult).toHaveBeenCalledWith(
        result,
        undefined,
        undefined,
        false,
      );
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("runs a real LastPass direct login, then imports the resulting csv through the generic path", async () => {
      await setup("lastpasscsv", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      component().formGroup.controls.lastPassEmail.setValue("user@example.com");
      component().formGroup.controls.includeSharedFolders.setValue(true);
      lastPassDirectImportService.handleImport.mockResolvedValue("url,username,password\n");
      importService.getImporter.mockReturnValue({} as any);
      const result = new ImportResult();
      importService.import.mockResolvedValue(result);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(lastPassDirectImportService.handleImport).toHaveBeenCalledWith(
        "user@example.com",
        true,
        expect.any(LastPassAuthSession),
      );
      expect(importService.getImporter).toHaveBeenCalledWith(
        "lastpasscsv",
        expect.any(Function),
        undefined,
      );
      expect(importService.import).toHaveBeenCalledWith(
        {},
        "url,username,password\n",
        undefined,
        undefined,
        false,
      );
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("surfaces a LastPass login failure as an inline email field error, not the generic error dialog", async () => {
      await setup("lastpasscsv", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      component().formGroup.controls.lastPassEmail.setValue("user@example.com");
      lastPassDirectImportService.handleImport.mockRejectedValue(new Error("Invalid password"));
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(component().formGroup.controls.lastPassEmail.errors).toEqual({
        errors: { message: "incorrectUsernameOrPasswordV2" },
      });
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("recovers on a retry after a LastPass login failure, instead of leaving submit() permanently blocked", async () => {
      await setup("lastpasscsv", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      component().formGroup.controls.lastPassEmail.setValue("user@example.com");
      lastPassDirectImportService.handleImport.mockRejectedValueOnce(new Error("Invalid password"));
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().submit();
      await component().lastPassLogin();
      expect(continueSpy).not.toHaveBeenCalled();

      lastPassDirectImportService.handleImport.mockResolvedValueOnce("url,username,password\n");
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());

      await component().submit();
      await component().lastPassLogin();

      expect(lastPassDirectImportService.handleImport).toHaveBeenCalledTimes(2);
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("does not fetch Chromium logins when no profile is selected, but does once one is", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      await setup("chromecsv", ClientType.Desktop);

      await component().submit();
      expect(importMetadataService.getChromiumLogins).not.toHaveBeenCalled();

      component().formGroup.controls.profile.setValue("Default");
      importMetadataService.getChromiumLogins.mockResolvedValue([
        { login: { url: "https://example.com", username: "alice", password: "hunter2", note: "" } },
      ]);
      importService.getImporter.mockReturnValue({} as any);
      importService.import.mockResolvedValue(new ImportResult());

      await component().submit();
      expect(importMetadataService.getChromiumLogins).toHaveBeenCalledWith("chromecsv", "Default");
    });

    it("imports a Chromium profile's real logins through the generic csv path", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      await setup("chromecsv", ClientType.Desktop);
      component().formGroup.controls.profile.setValue("Default");
      importMetadataService.getChromiumLogins.mockResolvedValue([
        { login: { url: "https://example.com", username: "alice", password: "hunter2", note: "" } },
      ]);
      importService.getImporter.mockReturnValue({} as any);
      const result = new ImportResult();
      importService.import.mockResolvedValue(result);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(importMetadataService.getChromiumLogins).toHaveBeenCalledWith("chromecsv", "Default");
      expect(importService.getImporter).toHaveBeenCalledWith(
        "chromecsv",
        expect.any(Function),
        undefined,
      );
      expect(importService.import).toHaveBeenCalledWith(
        {},
        expect.stringContaining("example.com"),
        undefined,
        undefined,
        false,
      );
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("opens the generic error dialog when the Chromium import returns no logins at all", async () => {
      importMetadataService.metadata$.mockReturnValue(
        of<ImporterUpgradeCapabilities>({
          type: "chromecsv",
          loaders: [Loader.file, Loader.chromium],
        }),
      );
      await setup("chromecsv", ClientType.Desktop);
      component().formGroup.controls.profile.setValue("Default");
      importMetadataService.getChromiumLogins.mockResolvedValue([]);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.objectContaining({ data: expect.any(Error) }),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });
  });

  describe("1Password direct import", () => {
    const flush = () => new Promise((resolve) => setTimeout(resolve));
    const imported = { ciphers: [{ type: 1, count: 1 }], folders: 0, collections: 0 };
    const account = { email: "user@example.com", subdomain: "acme", domain: "Global" } as const;
    const controls = () => component().formGroup.controls;

    beforeEach(() => {
      const original = importService.getImportOption.getMockImplementation();
      importService.getImportOption.mockImplementation((id) =>
        id === "1password"
          ? buildOption({
              id: "1password",
              name: "1Password",
              acceptedFileTypes: ["1pux", "json", "1pif", "csv"],
              pasteFormats: ["json", "1pif", "csv"],
              hasDirectImporter: true,
            })
          : original?.(id),
      );
      importService.onePasswordSignInMethods.mockResolvedValue({ password: true, sso: false });
      importService.openOnePassword.mockImplementation(async () => openedOnePasswordAccount());
      importService.submitOnePassword.mockResolvedValue(imported);
    });

    const fillAccount = () => {
      controls().onePasswordEmail.setValue(account.email);
      controls().onePasswordSignInAddress.setValue(account.subdomain);
    };

    /** Presses Continue on the account details and waits for the Secret Key and password screen. */
    const reachCredentials = async () => {
      component().continueFromIntro();
      fixture.detectChanges();
      fillAccount();
      await component().submit();
      await flush();
      fixture.detectChanges();
    };

    it("goes direct by default on the desktop app, but not on the web vault", async () => {
      await setup("1password", ClientType.Desktop);
      expect(component().primaryMode()).toBe("direct");
      TestBed.resetTestingModule();

      await setup("1password", ClientType.Web);
      expect(component().primaryMode()).toBe("manual");
    });

    it("enables the account fields only on the credentials sub-step, with the domain on 1password.com", async () => {
      await setup("1password", ClientType.Desktop);
      expect(controls().onePasswordEmail.disabled).toBe(true);

      component().continueFromIntro();
      fixture.detectChanges();

      expect(controls().onePasswordEmail.disabled).toBe(false);
      expect(controls().onePasswordSignInAddress.disabled).toBe(false);
      expect(controls().onePasswordDomain.value).toBe("Global");
      expect(controls().keeperEmail.disabled).toBe(true);
      expect(controls().lastPassEmail.disabled).toBe(true);
      expect(byId("importer-controls_input_onepassword-email")).toBeTruthy();
      expect(byId("importer-controls_input_onepassword-sign-in-address")).toBeTruthy();
      expect(byId("importer-controls_select_onepassword-domain")).toBeTruthy();
    });

    it("shows a required error on the email and the sign-in address, and goes no further", async () => {
      await setup("1password", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();

      await component().submit();

      expect(controls().onePasswordEmail.errors).toMatchObject({
        requiredWithMessage: { message: "emailIsRequired" },
      });
      expect(controls().onePasswordSignInAddress.errors).toMatchObject({
        requiredWithMessage: { message: "signInAddressIsRequired" },
      });
      expect(importService.onePasswordSignInMethods).not.toHaveBeenCalled();
    });

    it("asks for a valid email and sign-in address", async () => {
      await setup("1password", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();

      controls().onePasswordEmail.setValue("user@");
      controls().onePasswordSignInAddress.setValue("acme.1password.com");

      expect(controls().onePasswordEmail.errors).toMatchObject({
        trimmedEmail: { message: "enterValidEmailAddress" },
      });
      expect(controls().onePasswordSignInAddress.errors).toMatchObject({
        subdomain: { message: "enterValidSignInAddress" },
      });
    });

    it("shows the Secret Key and password screen once 1Password says the account signs in with them", async () => {
      await setup("1password", ClientType.Desktop);

      await reachCredentials();

      expect(component().onePasswordUi.screen().kind).toBe("credentials");
      expect(byId("importer-controls_input_onepassword-secret-key")).toBeTruthy();
      expect(byId("importer-controls_input_onepassword-password")).toBeTruthy();
      expect(importService.openOnePassword).not.toHaveBeenCalled();
    });

    it("opens the account and submits it at once with no location step, then syncs and continues", async () => {
      await setup("1password", ClientType.Desktop);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);
      await reachCredentials();

      component().onePasswordUi.submitCredentials({ secretKey: "A3-KEY", password: "pw" });
      await component().onePasswordLogin();

      expect(importService.openOnePassword).toHaveBeenCalledWith(
        expect.objectContaining({
          credentials: expect.objectContaining({ account_key: "A3-KEY", password: "pw" }),
        }),
      );
      expect(importService.submitOnePassword).toHaveBeenCalledWith(
        expect.anything(),
        undefined,
        undefined,
        false,
      );
      expect(syncService.fullSync).toHaveBeenCalled();
      expect(continueSpy).toHaveBeenCalledTimes(1);
      expect(stagingService.current()).toBeUndefined();
    });

    it("signs in on this step and stages the opened account for the location step when there is one", async () => {
      destinationService = destinationsEmitting({
        options: [
          { id: "myVault", kind: "myVault", sharedFolders: [], restrictions: [], removedTypes: [] },
        ],
        hasStep: true,
      });
      await setup("1password", ClientType.Desktop);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);
      await reachCredentials();

      component().onePasswordUi.submitCredentials({ secretKey: "A3-KEY", password: "pw" });
      await component().onePasswordLogin();

      expect(importService.openOnePassword).toHaveBeenCalledTimes(1);
      expect(importService.submitOnePassword).not.toHaveBeenCalled();
      expect(stagingService.current()).toEqual({
        kind: "onepassword",
        account,
        opened: expect.any(OpenedOnePasswordAccount),
      });
      expect(JSON.stringify(stagingService.current())).not.toContain("A3-KEY");
      expect(syncService.fullSync).not.toHaveBeenCalled();
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("starts step 2 over on Back from the login screens, as Keeper and LastPass do", async () => {
      await setup("1password", ClientType.Desktop);
      await reachCredentials();
      const backSpy = jest.fn();
      component().back.subscribe(backSpy);

      component().onBack();
      fixture.detectChanges();

      expect(component().directStep()).toBe("intro");
      expect(component().onePasswordUi.loginActive()).toBe(false);
      expect(controls().onePasswordEmail.value).toBe("");
      expect(backSpy).not.toHaveBeenCalled();
    });

    it("leaves step 2 on Back from its first page", async () => {
      await setup("1password", ClientType.Desktop);
      const backSpy = jest.fn();
      component().back.subscribe(backSpy);

      component().onBack();

      expect(backSpy).toHaveBeenCalledTimes(1);
    });

    describe("after the location step hands the account back", () => {
      it("shows the account details again with the values kept, to sign in again", async () => {
        stagingService.returnToOnePasswordStep({ account });

        await setup("1password", ClientType.Desktop);
        await flush();
        fixture.detectChanges();

        expect(component().directStep()).toBe("credentials");
        expect(controls().onePasswordEmail.value).toBe(account.email);
        expect(controls().onePasswordSignInAddress.value).toBe(account.subdomain);
        expect(controls().onePasswordDomain.value).toBe(account.domain);
        expect(component().onePasswordUi.loginActive()).toBe(false);
        expect(importService.onePasswordSignInMethods).not.toHaveBeenCalled();
        expect(stagingService.takeOnePasswordStepReturn()).toBeUndefined();
      });
    });
  });

  describe("with location selection", () => {
    const withStep: ImportDestinations = {
      options: [
        { id: "myVault", kind: "myVault", sharedFolders: [], restrictions: [], removedTypes: [] },
      ],
      hasStep: true,
    };

    beforeEach(() => {
      destinationService = destinationsEmitting(withStep);
    });

    it("parses without an organization, stages the raw file with that result, and emits continue with no sync or dialog", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      const importer = {} as any;
      importService.getImporter.mockReturnValue(importer);
      const result = new ImportResult();
      result.ciphers = [CipherType.Login, CipherType.Login, CipherType.Card].map((type) =>
        Object.assign(new CipherView(), { type }),
      );
      importService.parse.mockResolvedValue(result);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(importService.getImporter).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(Function),
        undefined,
      );
      expect(importService.parse).toHaveBeenCalledWith(importer, "a,b");
      expect(importService.import).not.toHaveBeenCalled();
      // The parse itself is not kept: location selection parses again.
      expect(stagingService.current()).toEqual({
        kind: "file",
        importType: "dashlane",
        format: expect.any(String),
        contents: "a,b",
        filePassword: null,
        itemTypeCounts: { [CipherType.Login]: 2, [CipherType.Card]: 1 },
        importedFile: { name: "export.csv" },
      });
      expect(syncService.fullSync).not.toHaveBeenCalled();
      expect(dialogService.open).not.toHaveBeenCalled();
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("stages the csv from a LastPass direct login for location selection instead of importing it", async () => {
      await setup("lastpasscsv", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      component().formGroup.controls.lastPassEmail.setValue("user@example.com");
      lastPassDirectImportService.handleImport.mockResolvedValue("url,username,password\n");
      const importer = {} as any;
      importService.getImporter.mockReturnValue(importer);
      const result = new ImportResult();
      result.ciphers = [CipherType.Login, CipherType.Login].map((type) =>
        Object.assign(new CipherView(), { type }),
      );
      importService.parse.mockResolvedValue(result);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(importService.parse).toHaveBeenCalledWith(importer, "url,username,password\n");
      expect(importService.import).not.toHaveBeenCalled();
      expect(stagingService.current()).toEqual(
        expect.objectContaining({
          kind: "file",
          importType: "lastpasscsv",
          format: "lastpasscsv",
          contents: "url,username,password\n",
          itemTypeCounts: { [CipherType.Login]: 2 },
        }),
      );
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("stages pasted text without a file name, even when a file was chosen earlier", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["x"], "earlier.csv"));
      component().formGroup.controls.method.setValue("paste");
      component().formGroup.controls.fileContents.setValue("a,b");
      importService.getImporter.mockReturnValue({} as any);
      importService.parse.mockResolvedValue(new ImportResult());

      await component().onContinue();

      expect(stagingService.current()).toEqual(
        expect.objectContaining({ kind: "file", contents: "a,b", importedFile: undefined }),
      );
    });

    it("keeps the password the importer asked for, so location selection doesn't ask again", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      dialogService.open.mockReturnValue({ closed: of("file-secret") } as any);
      let askForPassword!: () => Promise<string>;
      importService.getImporter.mockImplementation((_format, callback) => {
        askForPassword = callback;
        return {} as any;
      });
      importService.parse.mockImplementation(async () => {
        await askForPassword();
        return new ImportResult();
      });

      await component().onContinue();

      expect(stagingService.current()).toEqual(
        expect.objectContaining({ kind: "file", filePassword: "file-secret" }),
      );
    });

    it("stages an organization's encrypted export unparsed, for location selection to read with that organization's key", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      importService.parse.mockRejectedValue(
        new ImportResultError("importEncKeyError", ImportResultErrorKey.AccountMismatch),
      );
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(stagingService.current()).toEqual(
        expect.objectContaining({ kind: "file", contents: "a,b", itemTypeCounts: undefined }),
      );
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("still fails an encrypted-export error that isn't an account mismatch", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      importService.parse.mockRejectedValue(new ImportResultError("importEncKeyError"));

      await component().onContinue();

      expect(stagingService.current()).toBeUndefined();
      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.objectContaining({ data: expect.any(Error) }),
      );
    });

    it("decides once, at Continue, whether to stage: a destination lookup that re-emits mid-parse can't send the policy-gated items to the personal vault", async () => {
      const destinations$ = new BehaviorSubject<ImportDestinations>(withStep);
      destinationService = Object.assign(mock<ImportDestinationServiceAbstraction>(), {
        destinations$,
      });
      policyService.policyAppliesToUser$.mockReturnValue(of(true));
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      importService.parse.mockImplementation(async () => {
        destinations$.next(noStep);
        return new ImportResult();
      });

      await component().onContinue();

      expect(importService.import).not.toHaveBeenCalled();
      expect(importService.importImportResult).not.toHaveBeenCalled();
      expect(stagingService.current()).toEqual(expect.objectContaining({ kind: "file" }));
    });

    it.each([
      [ImportResultErrorKey.InvalidFormat, "importDataFormatInvalid"],
      [ImportResultErrorKey.InvalidStructure, "importFileStructureInvalid"],
    ])(
      "shows %s inline when the parse before the destination step fails",
      async (kind, message) => {
        destinationService = Object.assign(mock<ImportDestinationServiceAbstraction>(), {
          destinations$: new BehaviorSubject<ImportDestinations>(withStep),
        });
        await setup("dashlane", ClientType.Web);
        component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
        importService.getImporter.mockReturnValue({} as any);
        importService.parse.mockRejectedValue(new ImportResultError("raw importer text", kind));

        await component().onContinue();

        expect(component().formGroup.controls.file.getError("importContent").message).toBe(message);
        expect(stagingService.current()).toBeUndefined();
        expect(dialogService.open).not.toHaveBeenCalledWith(
          ImportErrorDialogComponent,
          expect.anything(),
        );
      },
    );

    it("stages the kdbx file and credentials instead of calling the SDK", async () => {
      await setup("keepass", ClientType.Web);
      component().formGroup.controls.file.setValue({
        name: "export.kdbx",
        arrayBuffer: () => Promise.resolve(kdbxHeader()),
      } as unknown as File);
      component().formGroup.controls.kdbxPassword.setValue("hunter2");
      fixture.detectChanges();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().submit();

      expect(importService.importWithSdk).not.toHaveBeenCalled();
      expect(stagingService.current()).toEqual({
        kind: "sdk",
        format: "keepasskdbx",
        file: new Uint8Array(kdbxHeader()),
        credentials: { kind: "passwordWithKeyFile", password: "hunter2", keyFile: null },
        importedFile: { name: "export.kdbx" },
      });
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("validates and stages a fetched Keeper vault instead of importing it", async () => {
      await setup("keeper", ClientType.Desktop);
      component().continueFromIntro();
      fixture.detectChanges();
      component().formGroup.controls.keeperEmail.setValue("user@example.com");
      const result = new ImportResult();
      keeperDirectImportService.handleImport.mockResolvedValue({ result, errors: [] });
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(importService.validateParsed).toHaveBeenCalledWith(result);
      expect(importService.importImportResult).not.toHaveBeenCalled();
      expect(stagingService.current()).toEqual({ kind: "parsed", importType: "keeper", result });
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("stages nothing and shows the error dialog when the file can't be parsed", async () => {
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      importService.parse.mockRejectedValue(new Error("importFormatError"));
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(stagingService.current()).toBeUndefined();
      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.objectContaining({ data: expect.any(Error) }),
      );
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("does not block on the ownership policy when there is an importable org", async () => {
      policyService.policyAppliesToUser$.mockReturnValue(of(true));
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      importService.getImporter.mockReturnValue({} as any);
      importService.parse.mockResolvedValue(new ImportResult());
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(stagingService.current()).toBeDefined();
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("still blocks on the ownership policy when there is no importable org", async () => {
      policyService.policyAppliesToUser$.mockReturnValue(of(true));
      destinationService = destinationsEmitting({ options: [], hasStep: false });
      await setup("dashlane", ClientType.Web);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "personalOwnershipPolicyInEffectImports" }),
      );
      expect(stagingService.current()).toBeUndefined();
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("fails closed with the generic error, and logs only the error name, when the destination lookup fails", async () => {
      destinationService = Object.assign(mock<ImportDestinationServiceAbstraction>(), {
        destinations$: throwError(() => new TypeError("lookup failed for Acme Co")),
      });
      await setup("dashlane", ClientType.Web);
      component().formGroup.controls.file.setValue(new File(["a,b"], "export.csv"));
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await component().onContinue();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "errorOccurred" }),
      );
      expect(logService.error).toHaveBeenCalledWith(
        "Error loading import destinations:",
        "TypeError",
      );
      expect(importService.parse).not.toHaveBeenCalled();
      expect(importService.import).not.toHaveBeenCalled();
      expect(stagingService.current()).toBeUndefined();
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("keeps Continue blocked until the destination lookup resolves", async () => {
      destinationService = Object.assign(mock<ImportDestinationServiceAbstraction>(), {
        destinations$: new Subject<ImportDestinations>().asObservable(),
      });
      await setup("dashlane", ClientType.Web);

      expect(component().continueBlocked()).toBe(true);
    });
  });
});
