import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherEncryptionService } from "@bitwarden/common/vault/abstractions/cipher-encryption.service";
import { CipherSdkService } from "@bitwarden/common/vault/abstractions/cipher-sdk.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderApiServiceAbstraction } from "@bitwarden/common/vault/abstractions/folder/folder-api.service.abstraction";
import { DialogService } from "@bitwarden/components";
import { KeyService, UserAsymmetricKeysRegenerationService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { CryptoFunctionService } from "@bitwarden/legacy-crypto";
import { LogService } from "@bitwarden/logging";
import { FlightRecorderService } from "@bitwarden/logging-angular";

import { DataRecoveryComponent, StepStatus } from "./data-recovery.component";
import { RecoveryStep, RecoveryWorkingData } from "./steps";

// Mock SdkLoadService
jest.mock("@bitwarden/common/platform/abstractions/sdk/sdk-load.service", () => ({
  SdkLoadService: {
    Ready: Promise.resolve(),
  },
}));

describe("DataRecoveryComponent", () => {
  let component: DataRecoveryComponent;
  let fixture: ComponentFixture<DataRecoveryComponent>;

  // Mock Services
  let mockI18nService: MockProxy<I18nService>;
  let mockApiService: MockProxy<ApiService>;
  let mockAccountService: FakeAccountService;
  let mockKeyService: MockProxy<KeyService>;
  let mockFolderApiService: MockProxy<FolderApiServiceAbstraction>;
  let mockCipherEncryptService: MockProxy<CipherEncryptionService>;
  let mockDialogService: MockProxy<DialogService>;
  let mockPrivateKeyRegenerationService: MockProxy<UserAsymmetricKeysRegenerationService>;
  let mockLogService: MockProxy<LogService>;
  let mockCryptoFunctionService: MockProxy<CryptoFunctionService>;
  let mockFileDownloadService: MockProxy<FileDownloadService>;
  let mockFlightRecorder: MockProxy<FlightRecorderService>;

  const mockUserId = "user-id" as UserId;

  beforeEach(async () => {
    mockI18nService = mock<I18nService>();
    mockApiService = mock<ApiService>();
    mockAccountService = mockAccountServiceWith(mockUserId);
    mockKeyService = mock<KeyService>();
    mockFolderApiService = mock<FolderApiServiceAbstraction>();
    mockCipherEncryptService = mock<CipherEncryptionService>();
    mockDialogService = mock<DialogService>();
    mockPrivateKeyRegenerationService = mock<UserAsymmetricKeysRegenerationService>();
    mockLogService = mock<LogService>();
    mockCryptoFunctionService = mock<CryptoFunctionService>();
    mockFileDownloadService = mock<FileDownloadService>();
    mockFlightRecorder = mock<FlightRecorderService>();
    mockFlightRecorder.read.mockResolvedValue([]);

    mockI18nService.t.mockImplementation((key) => `${key}_used-i18n`);

    await TestBed.configureTestingModule({
      imports: [DataRecoveryComponent],
      providers: [
        provideRouter([]),
        { provide: I18nService, useValue: mockI18nService },
        { provide: ApiService, useValue: mockApiService },
        { provide: AccountService, useValue: mockAccountService },
        { provide: KeyService, useValue: mockKeyService },
        { provide: FolderApiServiceAbstraction, useValue: mockFolderApiService },
        { provide: CipherEncryptionService, useValue: mockCipherEncryptService },
        { provide: CipherService, useValue: mock<CipherService>() },
        { provide: CipherSdkService, useValue: mock<CipherSdkService>() },
        { provide: DialogService, useValue: mockDialogService },
        {
          provide: UserAsymmetricKeysRegenerationService,
          useValue: mockPrivateKeyRegenerationService,
        },
        { provide: LogService, useValue: mockLogService },
        { provide: CryptoFunctionService, useValue: mockCryptoFunctionService },
        { provide: FileDownloadService, useValue: mockFileDownloadService },
        { provide: FlightRecorderService, useValue: mockFlightRecorder },
        { provide: ConfigService, useValue: { getFeatureFlag$: () => new BehaviorSubject(false) } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DataRecoveryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  describe("Component Initialization", () => {
    it("should create", () => {
      expect(component).toBeTruthy();
    });

    it("should initialize with default signal values", () => {
      expect(component.status()).toBe(StepStatus.NotStarted);
      expect(component.hasStarted()).toBe(false);
      expect(component.diagnosticsCompleted()).toBe(false);
      expect(component.recoveryCompleted()).toBe(false);
      expect(component.hasIssues()).toBe(false);
    });

    it("should initialize steps in correct order", () => {
      const steps = component.steps();
      expect(steps.length).toBe(6);
      expect(steps[0].title).toBe("recoveryStepUserInfoTitle_used-i18n");
      expect(steps[1].title).toBe("recoveryStepSyncTitle_used-i18n");
      expect(steps[2].title).toBe("recoveryStepPrivateKeyTitle_used-i18n");
      expect(steps[3].title).toBe("recoveryStepFoldersTitle_used-i18n");
      expect(steps[4].title).toBe("recoveryStepCipherTitle_used-i18n");
      expect(steps[5].title).toBe("recoveryStepAttachmentTitle_used-i18n");
    });
  });

  describe("runDiagnostics", () => {
    let mockSteps: MockProxy<RecoveryStep>[];

    beforeEach(() => {
      // Create mock steps
      mockSteps = Array(6)
        .fill(null)
        .map(() => {
          const mockStep = mock<RecoveryStep>();
          mockStep.title = "mockStep";
          mockStep.message = undefined;
          mockStep.repairedItems = undefined;
          mockStep.runDiagnostics.mockResolvedValue(true);
          mockStep.canRecover.mockReturnValue(false);
          return mockStep;
        });

      // Replace recovery steps with mocks
      component["recoverySteps"] = mockSteps;
    });

    it("links to the items a step repaired, by name", async () => {
      mockSteps[4].repairedItems = [{ id: "cipher-1", name: "My login" }];

      await component.runDiagnostics();
      fixture.detectChanges();

      const link: HTMLAnchorElement = fixture.nativeElement.querySelector("a[href*='cipher-1']");
      expect(link.textContent?.trim()).toBe("My login");
      expect(link.getAttribute("href")).toContain("itemId=cipher-1");
      expect(link.getAttribute("href")).toContain("action=view");
    });

    it("should not run if already running", async () => {
      component["status"].set(StepStatus.InProgress);
      await component.runDiagnostics();

      expect(mockSteps[0].runDiagnostics).not.toHaveBeenCalled();
    });

    it("should set hasStarted, isRunning and initialize workingData", async () => {
      await component.runDiagnostics();

      expect(component.hasStarted()).toBe(true);
      expect(component["workingData"]).toBeDefined();
      expect(component["workingData"]?.userId).toBeNull();
      expect(component["workingData"]?.userKey).toBeNull();
    });

    it("should run diagnostics for all steps", async () => {
      await component.runDiagnostics();

      mockSteps.forEach((step) => {
        expect(step.runDiagnostics).toHaveBeenCalledWith(
          component["workingData"],
          expect.anything(),
        );
      });
    });

    it("should mark steps as completed when diagnostics succeed", async () => {
      await component.runDiagnostics();

      const steps = component.steps();
      steps.forEach((step) => {
        expect(step.status).toBe(StepStatus.Completed);
      });
    });

    it("should mark steps as failed when diagnostics return false", async () => {
      mockSteps[2].runDiagnostics.mockResolvedValue(false);

      await component.runDiagnostics();

      const steps = component.steps();
      expect(steps[2].status).toBe(StepStatus.Failed);
    });

    it("should mark steps as failed when diagnostics throw error", async () => {
      mockSteps[3].runDiagnostics.mockRejectedValue(new Error("Test error"));

      await component.runDiagnostics();

      const steps = component.steps();
      expect(steps[3].status).toBe(StepStatus.Failed);
      expect(steps[3].message).toBe("Test error");
    });

    it("should continue diagnostics even if a step fails", async () => {
      mockSteps[1].runDiagnostics.mockRejectedValue(new Error("Step 1 failed"));
      mockSteps[3].runDiagnostics.mockResolvedValue(false);

      await component.runDiagnostics();

      // All steps should have been called despite failures
      mockSteps.forEach((step) => {
        expect(step.runDiagnostics).toHaveBeenCalled();
      });
    });

    it("should set hasIssues to true when a step can recover", async () => {
      mockSteps[2].runDiagnostics.mockResolvedValue(false);
      mockSteps[2].canRecover.mockReturnValue(true);

      await component.runDiagnostics();

      expect(component.hasIssues()).toBe(true);
    });

    it("should set hasIssues to false when no step can recover", async () => {
      mockSteps.forEach((step) => {
        step.runDiagnostics.mockResolvedValue(true);
        step.canRecover.mockReturnValue(false);
      });

      await component.runDiagnostics();

      expect(component.hasIssues()).toBe(false);
    });

    it("should set diagnosticsCompleted and status to completed when complete", async () => {
      await component.runDiagnostics();

      expect(component.diagnosticsCompleted()).toBe(true);
      expect(component.status()).toBe(StepStatus.Completed);
    });
  });

  describe("runRecovery", () => {
    let mockSteps: MockProxy<RecoveryStep>[];
    let mockWorkingData: RecoveryWorkingData;

    beforeEach(() => {
      mockWorkingData = {
        userId: mockUserId,
        userKey: null as any,
        isPrivateKeyCorrupt: false,
        ciphers: [],
        decryptedCiphers: [],
        partlyCorruptedCipherIds: new Set(),
        fieldsRemovedCipherIds: new Set(),
        folders: [],
      };

      mockSteps = Array(6)
        .fill(null)
        .map(() => {
          const mockStep = mock<RecoveryStep>();
          mockStep.title = "mockStep";
          mockStep.message = undefined;
          mockStep.canRecover.mockReturnValue(false);
          mockStep.runRecovery.mockResolvedValue();
          mockStep.runDiagnostics.mockResolvedValue(true);
          return mockStep;
        });

      component["recoverySteps"] = mockSteps;
      component["workingData"] = mockWorkingData;
    });

    it("should not run if already running", async () => {
      component["status"].set(StepStatus.InProgress);
      await component.runRecovery();

      expect(mockSteps[0].runRecovery).not.toHaveBeenCalled();
    });

    it("should not run if workingData is null", async () => {
      component["workingData"] = null;
      await component.runRecovery();

      expect(mockSteps[0].runRecovery).not.toHaveBeenCalled();
    });

    it("should only run recovery for steps that can recover", async () => {
      mockSteps[1].canRecover.mockReturnValue(true);
      mockSteps[3].canRecover.mockReturnValue(true);

      await component.runRecovery();

      expect(mockSteps[0].runRecovery).not.toHaveBeenCalled();
      expect(mockSteps[1].runRecovery).toHaveBeenCalled();
      expect(mockSteps[2].runRecovery).not.toHaveBeenCalled();
      expect(mockSteps[3].runRecovery).toHaveBeenCalled();
      expect(mockSteps[4].runRecovery).not.toHaveBeenCalled();
    });

    it("should set recoveryCompleted and status when successful", async () => {
      mockSteps[1].canRecover.mockReturnValue(true);

      await component.runRecovery();

      expect(component.recoveryCompleted()).toBe(true);
      expect(component.status()).toBe(StepStatus.Completed);
    });

    it("should set status to failed if recovery is cancelled", async () => {
      mockSteps[1].canRecover.mockReturnValue(true);
      mockSteps[1].runRecovery.mockRejectedValue(new Error("User cancelled"));

      await component.runRecovery();

      expect(component.status()).toBe(StepStatus.Failed);
      expect(component.recoveryCompleted()).toBe(false);
    });

    it("re-runs diagnostics after a recovery failure so a retry uses current results", async () => {
      mockSteps[1].canRecover.mockReturnValue(true);
      mockSteps[1].runRecovery.mockImplementation(() => {
        // The failing step repaired some items before failing, so its issue is now gone.
        mockSteps[1].canRecover.mockReturnValue(false);
        return Promise.reject(new Error("Failed to delete 1 of 2 ciphers"));
      });

      await component.runRecovery();

      mockSteps.forEach((step) => {
        expect(step.runDiagnostics).toHaveBeenCalledWith(mockWorkingData, expect.anything());
      });
      expect(component.hasIssues()).toBe(false);
      expect(component.status()).toBe(StepStatus.Failed);
      expect(component.recoveryCompleted()).toBe(false);
    });

    it("should re-run diagnostics after recovery completes", async () => {
      mockSteps[1].canRecover.mockReturnValue(true);

      await component.runRecovery();

      // Diagnostics should be called twice: once for initial diagnostic scan
      mockSteps.forEach((step) => {
        expect(step.runDiagnostics).toHaveBeenCalledWith(mockWorkingData, expect.anything());
      });
    });

    it("should update hasIssues after re-running diagnostics", async () => {
      // Setup initial state with an issue
      mockSteps[1].canRecover.mockReturnValue(true);
      mockSteps[1].runDiagnostics.mockResolvedValue(false);

      // After recovery completes, the issue should be fixed
      mockSteps[1].runRecovery.mockImplementation(() => {
        // Simulate recovery fixing the issue
        mockSteps[1].canRecover.mockReturnValue(false);
        mockSteps[1].runDiagnostics.mockResolvedValue(true);
        return Promise.resolve();
      });

      await component.runRecovery();

      // Verify hasIssues is updated after re-running diagnostics
      expect(component.hasIssues()).toBe(false);
    });
  });

  describe("diagnostics run markers", () => {
    beforeEach(() => {
      component["recoverySteps"] = Array(6)
        .fill(null)
        .map(() => {
          const mockStep = mock<RecoveryStep>();
          mockStep.title = "mockStep";
          mockStep.runDiagnostics.mockResolvedValue(true);
          mockStep.canRecover.mockReturnValue(true);
          mockStep.runRecovery.mockResolvedValue();
          return mockStep;
        });
    });

    it("numbers each diagnostics pass, including the one after repair", async () => {
      await component.runDiagnostics();
      await component.runRecovery();

      const markers = component["logger"]
        .getLogs()
        .filter((line) => line.startsWith("--- Diagnostics run"));
      expect(markers).toEqual(["--- Diagnostics run 1 ---", "--- Diagnostics run 2 ---"]);
    });
  });

  describe("saveDiagnosticLogs", () => {
    it("should call fileDownloadService with log content", async () => {
      await component.saveDiagnosticLogs();

      expect(mockFileDownloadService.download).toHaveBeenCalledWith({
        fileName: expect.stringContaining("data-recovery-logs-"),
        blobData: expect.any(String),
        blobOptions: { type: "text/plain" },
      });
    });

    it("should include timestamp in filename", async () => {
      await component.saveDiagnosticLogs();

      const downloadCall = mockFileDownloadService.download.mock.calls[0][0];
      expect(downloadCall.fileName).toMatch(/data-recovery-logs-\d{4}-\d{2}-\d{2}T.*\.txt/);
    });

    it("still downloads the diagnostic log when the event log cannot be read", async () => {
      mockFlightRecorder.read.mockRejectedValue(new Error("storage unavailable"));
      component["logger"].record("Found 1 undecryptable ciphers");

      await component.saveDiagnosticLogs();

      const blobData = mockFileDownloadService.download.mock.calls[0][0].blobData as string;
      expect(blobData).toContain("Found 1 undecryptable ciphers");
      expect(blobData).toContain(
        "=== Event log (CSV) ===\nEvent log unavailable: storage unavailable",
      );
    });

    it("combines the diagnostic log and the flight recorder event log in one file", async () => {
      mockFlightRecorder.read.mockResolvedValue([
        {
          timestamp: Date.UTC(2026, 10, 6),
          level: "INFO",
          target: "bitwarden_vault",
          message: "sync complete",
          fields: {},
        },
      ] as any);
      component["logger"].record("Found 1 undecryptable ciphers");

      await component.saveDiagnosticLogs();

      const blobData = mockFileDownloadService.download.mock.calls[0][0].blobData as string;
      const diagnosticIndex = blobData.indexOf("=== Diagnostic log ===");
      const eventIndex = blobData.indexOf("=== Event log (CSV) ===");
      expect(diagnosticIndex).toBe(0);
      expect(eventIndex).toBeGreaterThan(diagnosticIndex);
      expect(blobData.slice(diagnosticIndex, eventIndex)).toContain(
        "Found 1 undecryptable ciphers",
      );
      expect(blobData.slice(eventIndex)).toContain("sync complete");
    });
  });
});
