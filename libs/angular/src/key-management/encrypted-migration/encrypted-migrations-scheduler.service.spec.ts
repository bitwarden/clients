import { NavigationEnd, Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, of, Subject } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { EncryptedMigrator } from "@bitwarden/common/key-management/encrypted-migrator/encrypted-migrator.abstraction";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import {
  mockAccountInfoWith,
  mockAccountServiceWith,
  FakeAccountService,
  FakeStateProvider,
} from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService, ToastService } from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";

import {
  DefaultEncryptedMigrationsSchedulerService,
  ENCRYPTED_MIGRATION_DISMISSED,
} from "./encrypted-migrations-scheduler.service";
import { PromptDataRecoveryComponent } from "./prompt-data-recovery.component";
import { PromptMigrationPasswordComponent } from "./prompt-migration-password.component";

const SomeUser = "SomeUser" as UserId;
const AnotherUser = "SomeOtherUser" as UserId;
const accounts = {
  [SomeUser]: mockAccountInfoWith({
    name: "some user",
    email: "some.user@example.com",
  }),
  [AnotherUser]: mockAccountInfoWith({
    name: "some other user",
    email: "some.other.user@example.com",
  }),
};

describe("DefaultEncryptedMigrationsSchedulerService", () => {
  let service: DefaultEncryptedMigrationsSchedulerService;
  const mockAccountService = new FakeAccountService(accounts);
  const mockAuthService = mock<AuthService>();
  const mockEncryptedMigrator = mock<EncryptedMigrator>();
  const mockSyncService = mock<SyncService>();
  const mockDialogService = mock<DialogService>();
  const mockToastService = mock<ToastService>();
  const mockI18nService = mock<I18nService>();
  const mockLogService = mock<LogService>();
  const mockRouter = mock<Router>();

  const mockUserId = "test-user-id" as UserId;
  const mockMasterPassword = "test-master-password";

  let routerEvents$: Subject<NavigationEnd>;
  let lastSync$: BehaviorSubject<Date>;

  let stateProvider: FakeStateProvider;

  const dismissedDate = (userId: UserId) =>
    firstValueFrom(stateProvider.getUser(userId, ENCRYPTED_MIGRATION_DISMISSED).state$);

  beforeEach(() => {
    const mockDialogRef = {
      closed: of(mockMasterPassword),
    };

    jest.spyOn(PromptMigrationPasswordComponent, "open").mockReturnValue(mockDialogRef as any);
    stateProvider = new FakeStateProvider(mockAccountServiceWith(mockUserId));
    mockI18nService.t.mockReturnValue("translated_migrationsFailed");

    // The constructor subscribes to these, so they must be in place before it runs.
    routerEvents$ = new Subject<NavigationEnd>();
    lastSync$ = new BehaviorSubject(new Date());
    Object.assign(mockRouter, { events: routerEvents$ });
    mockAuthService.authStatusFor$.mockReturnValue(of(AuthenticationStatus.Unlocked));
    mockSyncService.lastSync$.mockImplementation((userId) =>
      userId === SomeUser ? lastSync$ : of(null),
    );

    service = new DefaultEncryptedMigrationsSchedulerService(
      mockSyncService,
      mockAccountService,
      stateProvider,
      mockEncryptedMigrator,
      mockAuthService,
      mockLogService,
      mockDialogService,
      mockToastService,
      mockI18nService,
      mockRouter,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("runMigrationsIfNeeded", () => {
    it("should return early if user is not unlocked", async () => {
      mockAuthService.authStatusFor$.mockReturnValue(of(AuthenticationStatus.Locked));

      await service.runMigrationsIfNeeded(mockUserId);

      expect(mockEncryptedMigrator.needsMigrations).not.toHaveBeenCalled();
      expect(mockLogService.info).not.toHaveBeenCalled();
    });

    it("should log and return when no migration is needed", async () => {
      mockAuthService.authStatusFor$.mockReturnValue(of(AuthenticationStatus.Unlocked));
      mockEncryptedMigrator.needsMigrations.mockResolvedValue("noMigrationNeeded");

      await service.runMigrationsIfNeeded(mockUserId);

      expect(mockEncryptedMigrator.needsMigrations).toHaveBeenCalledWith(mockUserId);
      expect(mockLogService.info).toHaveBeenCalledWith(
        `[EncryptedMigrationsScheduler] No migrations needed for user ${mockUserId}`,
      );
      expect(mockEncryptedMigrator.runMigrations).not.toHaveBeenCalled();
    });

    it("should run migrations without interaction when master password is not required", async () => {
      mockAuthService.authStatusFor$.mockReturnValue(of(AuthenticationStatus.Unlocked));
      mockEncryptedMigrator.needsMigrations.mockResolvedValue("needsMigration");

      await service.runMigrationsIfNeeded(mockUserId);

      expect(mockEncryptedMigrator.needsMigrations).toHaveBeenCalledWith(mockUserId);
      expect(mockLogService.info).toHaveBeenCalledWith(
        `[EncryptedMigrationsScheduler] User ${mockUserId} needs migrations without master password`,
      );
      expect(mockEncryptedMigrator.runMigrations).toHaveBeenCalledWith(mockUserId, null);
    });

    it("should run migrations with interaction when migration is needed", async () => {
      mockAuthService.authStatusFor$.mockReturnValue(of(AuthenticationStatus.Unlocked));
      mockEncryptedMigrator.needsMigrations.mockResolvedValue("needsMigrationWithMasterPassword");

      await service.runMigrationsIfNeeded(mockUserId);

      expect(mockEncryptedMigrator.needsMigrations).toHaveBeenCalledWith(mockUserId);
      expect(mockLogService.info).toHaveBeenCalledWith(
        `[EncryptedMigrationsScheduler] User ${mockUserId} needs migrations with master password`,
      );
      expect(PromptMigrationPasswordComponent.open).toHaveBeenCalledWith(mockDialogService);
      expect(mockEncryptedMigrator.runMigrations).toHaveBeenCalledWith(
        mockUserId,
        mockMasterPassword,
      );
    });
  });

  describe("runMigrationsWithoutInteraction", () => {
    it("should run migrations without master password", async () => {
      mockAuthService.authStatusFor$.mockReturnValue(of(AuthenticationStatus.Unlocked));
      mockEncryptedMigrator.needsMigrations.mockResolvedValue("needsMigration");

      await service.runMigrationsIfNeeded(mockUserId);

      expect(mockEncryptedMigrator.runMigrations).toHaveBeenCalledWith(mockUserId, null);
      expect(mockLogService.error).not.toHaveBeenCalled();
    });

    it("should handle errors during migration without interaction", async () => {
      const mockError = new Error("Migration failed");
      mockAuthService.authStatusFor$.mockReturnValue(of(AuthenticationStatus.Unlocked));
      mockEncryptedMigrator.needsMigrations.mockResolvedValue("needsMigration");
      mockEncryptedMigrator.runMigrations.mockRejectedValue(mockError);

      await service.runMigrationsIfNeeded(mockUserId);

      expect(mockEncryptedMigrator.runMigrations).toHaveBeenCalledWith(mockUserId, null);
      expect(mockLogService.error).toHaveBeenCalledWith(
        "[EncryptedMigrationsScheduler] Error during migration without interaction",
        mockError,
      );
    });
  });

  describe("runMigrationsWithInteraction", () => {
    beforeEach(() => {
      mockAuthService.authStatusFor$.mockReturnValue(of(AuthenticationStatus.Unlocked));
      mockEncryptedMigrator.needsMigrations.mockResolvedValue("needsMigrationWithMasterPassword");
    });

    it("should skip if migration was dismissed recently", async () => {
      const recentDismissDate = new Date(Date.now() - 12 * 60 * 60 * 1000); // 12 hours ago
      await stateProvider.setUserState(
        ENCRYPTED_MIGRATION_DISMISSED,
        recentDismissDate,
        mockUserId,
      );

      await service.runMigrationsIfNeeded(mockUserId);

      expect(mockLogService.info).toHaveBeenCalledWith(
        "[EncryptedMigrationsScheduler] Migration prompt dismissed recently, skipping for now.",
      );
      expect(PromptMigrationPasswordComponent.open).not.toHaveBeenCalled();
    });

    it("should prompt for migration if dismissed date is older than 24 hours", async () => {
      const oldDismissDate = new Date(Date.now() - 25 * 60 * 60 * 1000); // 25 hours ago
      await stateProvider.setUserState(ENCRYPTED_MIGRATION_DISMISSED, oldDismissDate, mockUserId);

      await service.runMigrationsIfNeeded(mockUserId);

      expect(PromptMigrationPasswordComponent.open).toHaveBeenCalledWith(mockDialogService);
      expect(mockEncryptedMigrator.runMigrations).toHaveBeenCalledWith(
        mockUserId,
        mockMasterPassword,
      );
    });

    it("should prompt for migration if no dismiss date exists", async () => {
      await service.runMigrationsIfNeeded(mockUserId);

      expect(PromptMigrationPasswordComponent.open).toHaveBeenCalledWith(mockDialogService);
      expect(mockEncryptedMigrator.runMigrations).toHaveBeenCalledWith(
        mockUserId,
        mockMasterPassword,
      );
    });

    it("should set dismiss date when empty password is provided", async () => {
      const mockDialogRef = {
        closed: of(""), // Empty password
      };
      jest.spyOn(PromptMigrationPasswordComponent, "open").mockReturnValue(mockDialogRef as any);

      await service.runMigrationsIfNeeded(mockUserId);

      expect(PromptMigrationPasswordComponent.open).toHaveBeenCalledWith(mockDialogService);
      expect(mockEncryptedMigrator.runMigrations).not.toHaveBeenCalled();
      expect(await dismissedDate(mockUserId)).toEqual(expect.any(Date));
    });

    it("should handle errors during migration prompt and show toast", async () => {
      const mockError = new Error("Migration failed");
      mockEncryptedMigrator.runMigrations.mockRejectedValue(mockError);

      await service.runMigrationsIfNeeded(mockUserId);

      expect(PromptMigrationPasswordComponent.open).toHaveBeenCalledWith(mockDialogService);
      expect(mockEncryptedMigrator.runMigrations).toHaveBeenCalledWith(
        mockUserId,
        mockMasterPassword,
      );
      expect(mockLogService.error).toHaveBeenCalledWith(
        "[EncryptedMigrationsScheduler] Error during migration prompt",
        mockError,
      );
      expect(mockToastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        message: "translated_migrationsFailed",
      });
    });
  });

  describe("promptDataRecovery", () => {
    beforeEach(() => {
      mockEncryptedMigrator.needsMigrations.mockResolvedValue("needsDataRecovery");
      jest
        .spyOn(PromptDataRecoveryComponent, "open")
        .mockReturnValue({ closed: of(undefined) } as any);
    });

    it("opens the data recovery prompt and does not run migrations", async () => {
      await service.runMigrationsIfNeeded(mockUserId);

      expect(PromptDataRecoveryComponent.open).toHaveBeenCalledWith(mockDialogService);
      expect(PromptMigrationPasswordComponent.open).not.toHaveBeenCalled();
      expect(mockEncryptedMigrator.runMigrations).not.toHaveBeenCalled();
    });

    // The dialog closes with no result for the primary action, "Later" and the close (X) button.
    it("sets the dismiss date when the prompt closes", async () => {
      await service.runMigrationsIfNeeded(mockUserId);

      expect(await dismissedDate(mockUserId)).toEqual(expect.any(Date));
    });

    it("logs, sets the dismiss date and shows no toast when the prompt fails", async () => {
      const mockError = new Error("Dialog failed");
      jest.spyOn(PromptDataRecoveryComponent, "open").mockImplementation(() => {
        throw mockError;
      });

      await service.runMigrationsIfNeeded(mockUserId);

      expect(mockLogService.error).toHaveBeenCalledWith(
        "[EncryptedMigrationsScheduler] Error during data recovery prompt",
        mockError,
      );
      expect(mockToastService.showToast).not.toHaveBeenCalled();
      expect(await dismissedDate(mockUserId)).toEqual(expect.any(Date));
    });

    it("does not open the prompt again within 24 hours", async () => {
      await service.runMigrationsIfNeeded(mockUserId);
      await service.runMigrationsIfNeeded(mockUserId);

      expect(PromptDataRecoveryComponent.open).toHaveBeenCalledTimes(1);
    });

    it("allows the next check after the prompt closes", async () => {
      await service.runMigrationsIfNeeded(mockUserId);

      expect(service.isMigrating).toBe(false);
    });
  });

  it("clears the migrating state when the migration check throws", async () => {
    mockEncryptedMigrator.needsMigrations.mockRejectedValue(new Error("Check failed"));

    await expect(service.runMigrationsIfNeeded(mockUserId)).rejects.toThrow("Check failed");

    expect(service.isMigrating).toBe(false);
  });

  describe("when the prompt was dismissed less than 24 hours ago", () => {
    // Bounds the loop the test exposes, so a failing run ends.
    const MAX_SYNCS = 5;

    beforeEach(async () => {
      jest.useFakeTimers();
      await stateProvider.setUserState(ENCRYPTED_MIGRATION_DISMISSED, new Date(), SomeUser);
      // Like MinimumKdfMigration, checking syncs first, and a completed sync updates the last sync date.
      mockEncryptedMigrator.needsMigrations.mockImplementation(async () => {
        if (mockEncryptedMigrator.needsMigrations.mock.calls.length <= MAX_SYNCS) {
          lastSync$.next(new Date());
        }
        return "needsMigrationWithMasterPassword";
      });
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it("does not check again for the sync that its own check started", async () => {
      routerEvents$.next(new NavigationEnd(1, "/vault", "/vault"));
      await jest.advanceTimersByTimeAsync(0);

      expect(mockEncryptedMigrator.needsMigrations.mock.calls.length).toBeLessThanOrEqual(1);
      expect(PromptMigrationPasswordComponent.open).not.toHaveBeenCalled();
    });
  });
});
