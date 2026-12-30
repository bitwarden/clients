import { TestBed } from "@angular/core/testing";
import { Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, Subject } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { LogoutService } from "@bitwarden/common/auth/logout";
import {
  SYNC_REPLAY_WARNING,
  SyncReplayWarning,
} from "@bitwarden/common/key-management/state-definitions";
import { StateProvider } from "@bitwarden/common/platform/state";
import {
  FakeAccountService,
  FakeStateProvider,
  mockAccountInfoWith,
  mockAccountServiceWith,
} from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DialogService } from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";

import {
  SyncReplayWarningDialogComponent,
  SyncReplayWarningResult,
} from "./sync-replay-warning-dialog.component";
import { SyncReplayWarningService } from "./sync-replay-warning.service";

const USER = "00000000-0000-0000-0000-000000000001" as UserId;
const OTHER_USER = "00000000-0000-0000-0000-000000000002" as UserId;

const flush = () => new Promise((resolve) => setTimeout(resolve));

describe("SyncReplayWarningService", () => {
  let accountService: FakeAccountService;
  let stateProvider: FakeStateProvider;
  let logoutService: MockProxy<LogoutService>;
  let logService: MockProxy<LogService>;
  let router: MockProxy<Router>;
  let authStatus$: BehaviorSubject<AuthenticationStatus>;
  let closed$: Subject<SyncReplayWarningResult | undefined>;
  let close: jest.Mock;
  let open: jest.SpyInstance;

  const warning = () => firstValueFrom(stateProvider.getUser(USER, SYNC_REPLAY_WARNING).state$);
  const refuseSync = (userId = USER) =>
    stateProvider.setUserState(SYNC_REPLAY_WARNING, SyncReplayWarning.Pending, userId);

  beforeEach(() => {
    accountService = mockAccountServiceWith(USER);
    stateProvider = new FakeStateProvider(accountService);
    logoutService = mock<LogoutService>();
    logService = mock<LogService>();
    router = mock<Router>();
    authStatus$ = new BehaviorSubject<AuthenticationStatus>(AuthenticationStatus.Unlocked);
    const authService = mock<AuthService>();
    authService.authStatusFor$.mockReturnValue(authStatus$);

    closed$ = new Subject();
    close = jest.fn();
    // Not a jest-mock-extended proxy: it copies `closed$` instead of keeping the reference.
    open = jest
      .spyOn(SyncReplayWarningDialogComponent, "open")
      .mockReturnValue({ closed: closed$, close } as Partial<
        DialogRef<SyncReplayWarningResult>
      > as DialogRef<SyncReplayWarningResult>);

    TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: AuthService, useValue: authService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: LogoutService, useValue: logoutService },
        { provide: LogService, useValue: logService },
        { provide: Router, useValue: router },
        { provide: StateProvider, useValue: stateProvider },
      ],
    });
    TestBed.inject(SyncReplayWarningService).init();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("shows nothing when no sync was refused", async () => {
    await flush();

    expect(open).not.toHaveBeenCalled();
  });

  it("shows one dialog when syncs are refused repeatedly", async () => {
    await refuseSync();
    await refuseSync();
    await flush();

    expect(open).toHaveBeenCalledTimes(1);
  });

  it("waits for the account to unlock", async () => {
    authStatus$.next(AuthenticationStatus.Locked);
    await refuseSync();
    await flush();
    expect(open).not.toHaveBeenCalled();

    authStatus$.next(AuthenticationStatus.Unlocked);
    await flush();

    expect(open).toHaveBeenCalledTimes(1);
  });

  it("closes the dialog and keeps the warning pending when the account locks", async () => {
    await refuseSync();
    await flush();

    authStatus$.next(AuthenticationStatus.Locked);
    await flush();

    expect(close).toHaveBeenCalledWith();
    expect(await warning()).toBe(SyncReplayWarning.Pending);
  });

  it("closes the dialog when the active account changes", async () => {
    await refuseSync();
    await flush();

    await accountService.addAccount(OTHER_USER, mockAccountInfoWith({ email: "b@example.com" }));
    await accountService.switchAccount(OTHER_USER);
    await flush();

    expect(close).toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("does not warn the active account about another account's sync", async () => {
    await refuseSync(OTHER_USER);
    await flush();

    expect(open).not.toHaveBeenCalled();
  });

  it("logs the user out and leaves the current page", async () => {
    await refuseSync();
    await flush();

    closed$.next(SyncReplayWarningResult.LogOut);
    await flush();

    expect(logoutService.logout).toHaveBeenCalledWith(USER, "userInitiated");
    expect(router.navigate).toHaveBeenCalledWith(["/"]);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("remembers that the user ignored the warning", async () => {
    await refuseSync();
    await flush();

    closed$.next(SyncReplayWarningResult.Ignore);
    await flush();

    expect(await warning()).toBe(SyncReplayWarning.Ignored);
    expect(open).toHaveBeenCalledTimes(1);
    expect(logoutService.logout).not.toHaveBeenCalled();
  });

  it("warns again when the dialog closes without a choice", async () => {
    await refuseSync();
    await flush();

    closed$.next(undefined);
    await flush();

    expect(open).toHaveBeenCalledTimes(2);
    expect(await warning()).toBe(SyncReplayWarning.Pending);
    expect(logoutService.logout).not.toHaveBeenCalled();
  });

  it("logs a failed logout and warns again", async () => {
    const error = new Error("boom");
    logoutService.logout.mockRejectedValue(error);
    await refuseSync();
    await flush();

    closed$.next(SyncReplayWarningResult.LogOut);
    await flush();

    expect(logService.error).toHaveBeenCalledWith(expect.any(String), error);
    expect(open).toHaveBeenCalledTimes(2);
  });
});
