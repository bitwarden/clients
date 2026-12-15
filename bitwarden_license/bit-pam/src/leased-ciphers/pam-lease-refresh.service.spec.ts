import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, map, of, Subject, Subscription } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { NotificationType } from "@bitwarden/common/enums";
import { NotificationResponse } from "@bitwarden/common/models/response/notification.response";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { Message, MessageListener } from "@bitwarden/common/platform/messaging";
import { ScheduledTaskNames, TaskSchedulerService } from "@bitwarden/common/platform/scheduling";
import { ServerNotificationsService } from "@bitwarden/common/platform/server-notifications";
import { SyncService } from "@bitwarden/common/platform/sync";
import { awaitAsync, FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";
import type { AccessLeaseView, Cipher as SdkCipher } from "@bitwarden/sdk-internal";

import { AccessLeaseSdkService } from "../abstractions/access-lease-sdk.service";

import { PAM_REFRESH_LEASES } from "./lease-messages";
import { LEASED_CIPHERS } from "./leased-cipher.state";
import { at, IN_AN_HOUR, leaseEntry, NOW, seedLeases } from "./leased-cipher.state.spec-util";
import { PamLeaseRefreshService } from "./pam-lease-refresh.service";

describe("PamLeaseRefreshService", () => {
  const userId = "3f5a3c8a-3b1e-4c8a-9b1e-3b1e4c8a9b1e" as UserId;

  let stateProvider: FakeStateProvider;
  let authStatuses$: BehaviorSubject<Record<UserId, AuthenticationStatus>>;
  let configService: MockProxy<ConfigService>;
  let accessLeaseSdkService: MockProxy<AccessLeaseSdkService>;
  let storedCiphers$: BehaviorSubject<Record<CipherId, CipherData>>;
  let notifications$: Subject<readonly [NotificationResponse, UserId]>;
  let lastSync$: BehaviorSubject<Date | null>;
  let messages$: Subject<Message<Record<string, unknown>>>;
  let taskSchedulerService: MockProxy<TaskSchedulerService>;
  let service: PamLeaseRefreshService;

  const lease = (cipherId: string, overrides: Partial<AccessLeaseView> = {}) =>
    ({
      id: `lease-${cipherId}`,
      cipherId,
      status: "active",
      notAfter: IN_AN_HOUR,
      ...overrides,
    }) as unknown as AccessLeaseView;
  /** An encrypted SDK cipher, as `leased_cipher_encrypted` returns it. */
  const sdkCipher = (fields: { id?: string; revisionDate?: string } = {}) =>
    ({
      type: 1,
      name: "2.encrypted",
      creationDate: at(-60_000),
      revisionDate: at(0),
      ...fields,
    }) as unknown as SdkCipher;
  const push = (type: NotificationType, payload?: unknown) =>
    notifications$.next([{ type, payload } as NotificationResponse, userId]);
  const stored = () => firstValueFrom(stateProvider.getUser(userId, LEASED_CIPHERS).state$);
  const storedIds = async () => Object.keys((await stored())?.leases ?? {});

  beforeEach(() => {
    jest.spyOn(Date, "now").mockReturnValue(NOW);

    stateProvider = new FakeStateProvider(mockAccountServiceWith(userId));
    authStatuses$ = new BehaviorSubject<Record<UserId, AuthenticationStatus>>({
      [userId]: AuthenticationStatus.Unlocked,
    });
    const authService = mock<AuthService>();
    authService.authStatuses$ = authStatuses$;
    authService.authStatusFor$.mockImplementation((id) =>
      authStatuses$.pipe(map((statuses) => statuses[id])),
    );
    configService = mock<ConfigService>();
    configService.userCachedFeatureFlag$.mockReturnValue(of(true));
    const organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(
      of([{ canAccessPrivilegedAccess: true } as Organization]),
    );
    accessLeaseSdkService = mock<AccessLeaseSdkService>();
    accessLeaseSdkService.listMyLeases.mockResolvedValue([]);
    accessLeaseSdkService.leasedCipherEncrypted.mockImplementation(async (_, id) =>
      sdkCipher({ id }),
    );
    storedCiphers$ = new BehaviorSubject<Record<CipherId, CipherData>>({});
    const cipherService = mock<CipherService>();
    cipherService.ciphers$.mockReturnValue(storedCiphers$);
    notifications$ = new Subject();
    const serverNotificationsService = mock<ServerNotificationsService>();
    serverNotificationsService.notifications$ = notifications$;
    lastSync$ = new BehaviorSubject<Date | null>(new Date(0));
    const syncService = mock<SyncService>();
    syncService.lastSync$.mockReturnValue(lastSync$);
    messages$ = new Subject();
    taskSchedulerService = mock<TaskSchedulerService>();
    taskSchedulerService.setTimeout.mockReturnValue(new Subscription());

    service = new PamLeaseRefreshService(
      stateProvider,
      authService,
      configService,
      organizationService,
      accessLeaseSdkService,
      cipherService,
      serverNotificationsService,
      syncService,
      new MessageListener(messages$),
      taskSchedulerService,
      mock<LogService>(),
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("refresh", () => {
    it("stores a full copy for each live active lease of the user", async () => {
      accessLeaseSdkService.listMyLeases.mockResolvedValue([
        lease("live"),
        lease("lapsed", { notAfter: at(-1) }),
        lease("revoked", { status: "revoked" }),
      ]);

      await service.refresh(userId);

      const state = await stored();
      expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledWith(userId);
      expect(await storedIds()).toEqual(["live"]);
      expect(state?.leases.live).toMatchObject({ leaseId: "lease-live", notAfter: IN_AN_HOUR });
      expect(state?.leases.live.cipher).toBeInstanceOf(CipherData);
      expect(state?.refreshedAt).toBe(NOW);
      expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledTimes(1);
    });

    it("skips a cipher the SDK still restricts", async () => {
      accessLeaseSdkService.listMyLeases.mockResolvedValue([lease("gated")]);
      accessLeaseSdkService.leasedCipherEncrypted.mockResolvedValue(undefined);

      await service.refresh(userId);

      expect((await stored())?.leases).toEqual({});
    });

    it("reuses a held copy and drops copies whose lease ended", async () => {
      await seedLeases(stateProvider, userId, [leaseEntry("kept"), leaseEntry("ended")]);
      accessLeaseSdkService.listMyLeases.mockResolvedValue([lease("kept")]);

      await service.refresh(userId);

      expect(await storedIds()).toEqual(["kept"]);
      expect(accessLeaseSdkService.leasedCipherEncrypted).not.toHaveBeenCalled();
    });

    it("clears copies when PAM is off for the user", async () => {
      await seedLeases(stateProvider, userId, [leaseEntry("kept")]);
      configService.userCachedFeatureFlag$.mockReturnValue(of(false));

      await service.refresh(userId);

      expect(await stored()).toBeNull();
      expect(accessLeaseSdkService.listMyLeases).not.toHaveBeenCalled();
    });

    it("writes nothing once the user has locked", async () => {
      accessLeaseSdkService.listMyLeases.mockResolvedValue([lease("live")]);
      authStatuses$.next({ [userId]: AuthenticationStatus.Locked });

      await service.refresh(userId);

      expect(await stored()).toBeNull();
    });
  });

  describe("start", () => {
    let subscription: Subscription;

    afterEach(() => subscription?.unsubscribe());

    it("refreshes at once, on an access-request push and when the popup asks", async () => {
      subscription = service.start();
      await awaitAsync();
      expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledTimes(1);

      push(NotificationType.RefreshAccessRequest);
      await awaitAsync();
      messages$.next({ command: PAM_REFRESH_LEASES.command, userId });
      await awaitAsync();
      push(NotificationType.RefreshSecurityTasks);
      messages$.next({ command: PAM_REFRESH_LEASES.command, userId: "someone-else" });
      await awaitAsync();

      expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledTimes(3);
    });

    it("refreshes after a full sync, not after every sync message", async () => {
      subscription = service.start();
      await awaitAsync();

      lastSync$.next(new Date(NOW));
      await awaitAsync();
      lastSync$.next(new Date(NOW));
      messages$.next({ command: "syncCompleted", successfully: true, userId });
      await awaitAsync();

      expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledTimes(2);
    });

    it("re-fetches a held copy when its cipher is edited", async () => {
      await seedLeases(stateProvider, userId, [leaseEntry("kept"), leaseEntry("other")]);
      accessLeaseSdkService.listMyLeases.mockResolvedValue([lease("kept"), lease("other")]);
      subscription = service.start();
      await awaitAsync();
      expect(accessLeaseSdkService.leasedCipherEncrypted).not.toHaveBeenCalled();
      accessLeaseSdkService.leasedCipherEncrypted.mockResolvedValue(
        sdkCipher({ id: "kept", revisionDate: at(0) }),
      );

      push(NotificationType.SyncCipherUpdate, { id: "kept" });
      await awaitAsync();

      expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledTimes(1);
      expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledWith(userId, "kept");
      expect((await stored())?.leases.kept.cipher.revisionDate).toBe(at(0));
    });

    it("re-fetches a held copy when the popup asks for its cipher", async () => {
      await seedLeases(stateProvider, userId, [leaseEntry("kept")]);
      accessLeaseSdkService.listMyLeases.mockResolvedValue([lease("kept")]);
      subscription = service.start();
      await awaitAsync();
      expect(accessLeaseSdkService.leasedCipherEncrypted).not.toHaveBeenCalled();

      messages$.next({ command: PAM_REFRESH_LEASES.command, userId, cipherId: "kept" });
      await awaitAsync();

      expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledTimes(1);
      expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledWith(userId, "kept");
    });

    it("fetches a new lease when the popup asks for a cipher it holds no copy of", async () => {
      subscription = service.start();
      await awaitAsync();
      accessLeaseSdkService.listMyLeases.mockResolvedValue([lease("new")]);

      messages$.next({ command: PAM_REFRESH_LEASES.command, userId, cipherId: "new" });
      await awaitAsync();

      expect(await storedIds()).toEqual(["new"]);
    });

    it("ignores an edit push for a cipher it holds no copy of", async () => {
      await seedLeases(stateProvider, userId, [leaseEntry("kept")]);
      accessLeaseSdkService.listMyLeases.mockResolvedValue([lease("kept")]);
      subscription = service.start();
      await awaitAsync();

      push(NotificationType.SyncCipherUpdate, { id: "unleased" });
      await awaitAsync();

      expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledTimes(1);
      expect(accessLeaseSdkService.leasedCipherEncrypted).not.toHaveBeenCalled();
    });

    describe("when the stored row moves past a held copy", () => {
      const row = (cipherId: string, fields: Partial<CipherData>) =>
        Object.assign(new CipherData(), { id: cipherId, revisionDate: at(-60_000), ...fields });
      const holdKept = async (fields: Partial<CipherData> = {}) => {
        const entry = leaseEntry("kept");
        Object.assign(entry.cipher, { revisionDate: at(-60_000), ...fields });
        await seedLeases(stateProvider, userId, [entry]);
        accessLeaseSdkService.listMyLeases.mockResolvedValue([lease("kept")]);
        subscription = service.start();
        await awaitAsync();
        expect(accessLeaseSdkService.leasedCipherEncrypted).not.toHaveBeenCalled();
      };
      const storeRow = async (fields: Partial<CipherData>) => {
        storedCiphers$.next({ ["kept" as CipherId]: row("kept", fields) });
        await awaitAsync();
      };

      it("re-fetches the copy when the row has a newer revision", async () => {
        await holdKept({ deletedDate: at(-120_000) });
        accessLeaseSdkService.leasedCipherEncrypted.mockResolvedValue(
          sdkCipher({ id: "kept", revisionDate: at(0) }),
        );

        await storeRow({ revisionDate: at(0) });

        expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledTimes(1);
        expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledWith(userId, "kept");
        const held = (await stored())?.leases.kept.cipher;
        expect(held?.revisionDate).toBe(at(0));
        expect(held?.deletedDate).toBeUndefined();
      });

      it("re-fetches the copy when the row is deleted without a new revision", async () => {
        await holdKept();

        await storeRow({ deletedDate: at(0) });

        expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledTimes(1);
      });

      it("re-fetches the copy when the row is archived", async () => {
        await holdKept();

        await storeRow({ archivedDate: at(0) });

        expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledTimes(1);
      });

      it("leaves the copy when the row is level, whatever the date precision", async () => {
        await holdKept({ revisionDate: "2026-10-15T11:59:00.123Z" });

        await storeRow({ revisionDate: "2026-10-15T11:59:00.1234567Z" });

        expect(accessLeaseSdkService.leasedCipherEncrypted).not.toHaveBeenCalled();
      });

      it("re-fetches once per stored state when the copy stays behind", async () => {
        await holdKept();
        accessLeaseSdkService.leasedCipherEncrypted.mockResolvedValue(
          sdkCipher({ id: "kept", revisionDate: at(-60_000) }),
        );

        await storeRow({ revisionDate: at(0) });
        await storeRow({ revisionDate: at(0) });

        expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledTimes(1);

        await storeRow({ revisionDate: at(1_000) });

        expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledTimes(2);
      });

      it("re-fetches every copy that fell behind with one lease read", async () => {
        const entries = ["first", "second"].map((cipherId) => {
          const entry = leaseEntry(cipherId);
          Object.assign(entry.cipher, { revisionDate: at(-60_000) });
          return entry;
        });
        await seedLeases(stateProvider, userId, entries);
        accessLeaseSdkService.listMyLeases.mockResolvedValue([lease("first"), lease("second")]);
        subscription = service.start();
        await awaitAsync();
        expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledTimes(1);

        storedCiphers$.next({
          ["first" as CipherId]: row("first", { revisionDate: at(0) }),
          ["second" as CipherId]: row("second", { revisionDate: at(0) }),
        });
        await awaitAsync();

        expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledTimes(2);
        expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledTimes(2);
        expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledWith(userId, "first");
        expect(accessLeaseSdkService.leasedCipherEncrypted).toHaveBeenCalledWith(userId, "second");
      });

      it("ignores a row it holds no copy of", async () => {
        await holdKept();

        storedCiphers$.next({ ["unleased" as CipherId]: row("unleased", { revisionDate: at(0) }) });
        await awaitAsync();

        expect(accessLeaseSdkService.leasedCipherEncrypted).not.toHaveBeenCalled();
      });
    });

    it("drops a revoked lease on refresh", async () => {
      await seedLeases(stateProvider, userId, [leaseEntry("kept"), leaseEntry("revoked")]);
      accessLeaseSdkService.listMyLeases.mockResolvedValue([lease("kept")]);

      subscription = service.start();
      await awaitAsync();

      expect(await storedIds()).toEqual(["kept"]);
    });

    it("prunes a lapsed lease when the expiry task runs, and reschedules", async () => {
      jest.useFakeTimers({ now: NOW });
      await seedLeases(stateProvider, userId, [
        leaseEntry("first", at(60_000)),
        leaseEntry("second"),
      ]);
      accessLeaseSdkService.listMyLeases.mockResolvedValue([
        lease("first", { notAfter: at(60_000) }),
        lease("second"),
      ]);
      subscription = service.start();
      await jest.advanceTimersByTimeAsync(0);
      expect(taskSchedulerService.setTimeout).toHaveBeenCalledTimes(1);
      expect(taskSchedulerService.setTimeout).toHaveBeenCalledWith(
        ScheduledTaskNames.pamLeaseExpiry,
        60_000,
      );

      await jest.advanceTimersByTimeAsync(60_000);
      const [[, expiryTask]] = taskSchedulerService.registerTaskHandler.mock.calls;
      expiryTask();
      await jest.advanceTimersByTimeAsync(0);

      expect(await storedIds()).toEqual(["second"]);
      expect(taskSchedulerService.setTimeout).toHaveBeenLastCalledWith(
        ScheduledTaskNames.pamLeaseExpiry,
        60 * 60_000 - 60_000,
      );
    });

    it("reads the leases again when the expiry task runs, keeping one extended elsewhere", async () => {
      jest.useFakeTimers({ now: NOW });
      accessLeaseSdkService.listMyLeases.mockResolvedValue([
        lease("first", { notAfter: at(60_000) }),
      ]);
      subscription = service.start();
      await jest.advanceTimersByTimeAsync(0);
      expect(await storedIds()).toEqual(["first"]);
      accessLeaseSdkService.listMyLeases.mockResolvedValue([
        lease("first", { notAfter: at(120_000) }),
      ]);

      await jest.advanceTimersByTimeAsync(60_000);
      const [[, expiryTask]] = taskSchedulerService.registerTaskHandler.mock.calls;
      expiryTask();
      await jest.advanceTimersByTimeAsync(0);

      expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledTimes(2);
      expect((await stored())?.leases.first.notAfter).toBe(at(120_000));
    });

    it("queues the expiry task's read, so a revocation pushed meanwhile is not undone", async () => {
      accessLeaseSdkService.listMyLeases.mockResolvedValue([lease("first")]);
      subscription = service.start();
      await awaitAsync();
      expect(await storedIds()).toEqual(["first"]);
      let resolveSlowList!: (leases: AccessLeaseView[]) => void;
      accessLeaseSdkService.listMyLeases
        .mockReturnValueOnce(new Promise((resolve) => (resolveSlowList = resolve)))
        .mockResolvedValueOnce([]);

      const [[, expiryTask]] = taskSchedulerService.registerTaskHandler.mock.calls;
      expiryTask();
      await awaitAsync();
      push(NotificationType.RefreshAccessRequest);
      await awaitAsync();
      resolveSlowList([lease("first")]);
      await awaitAsync();

      expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledTimes(3);
      expect(await storedIds()).toEqual([]);
    });

    it("clears a stale expiry timer before scheduling", async () => {
      const clear = jest.spyOn(
        service as unknown as { clearStaleExpiryTimer: () => Promise<void> },
        "clearStaleExpiryTimer",
      );

      subscription = service.start();
      await awaitAsync();

      expect(clear).toHaveBeenCalled();
    });

    it("retries a failed list once, then keeps the live copies", async () => {
      jest.useFakeTimers({ now: NOW });
      await seedLeases(stateProvider, userId, [leaseEntry("kept"), leaseEntry("lapsed", at(-1))]);
      accessLeaseSdkService.listMyLeases.mockRejectedValue(new Error("offline"));
      subscription = service.start();
      await jest.advanceTimersByTimeAsync(0);
      expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(30_000);
      expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledTimes(2);
      expect(await storedIds()).toEqual(["kept"]);

      await jest.advanceTimersByTimeAsync(5 * 60_000);
      expect(accessLeaseSdkService.listMyLeases).toHaveBeenCalledTimes(2);
    });
  });
});
