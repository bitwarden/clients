import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, Subscription } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { Send } from "@bitwarden/common/tools/send/models/domain/send";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { StateProvider } from "@bitwarden/state";

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

import {
  PREMIUM_TRIAL_FEATURES_TRIED,
  PremiumTrialProgress,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";

describe("PremiumTrialProgressService", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;
  const otherUserId = "00000000-0000-0000-0000-000000000002" as UserId;

  let sends$: BehaviorSubject<Send[]>;
  let hasRunHealthScan$: BehaviorSubject<boolean>;
  let stateProvider: FakeStateProvider;
  let logService: MockProxy<LogService>;
  let sut: PremiumTrialProgressService;
  let subscription: Subscription | undefined;

  const send = (type: SendType) => ({ type }) as Send;
  const remembered = () => stateProvider.getUser(userId, PREMIUM_TRIAL_FEATURES_TRIED);

  /** Subscribes as the hub does and returns the emissions so far. */
  const watch = (id = userId) => {
    const emissions: PremiumTrialProgress[] = [];
    subscription = sut.progress$(id).subscribe((progress) => emissions.push(progress));
    return emissions;
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    sends$ = new BehaviorSubject<Send[]>([]);
    hasRunHealthScan$ = new BehaviorSubject<boolean>(false);
    const accountService = mockAccountServiceWith(userId);
    stateProvider = new FakeStateProvider(accountService);
    logService = mock<LogService>();

    TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: accountService },
        {
          provide: HealthAccessService,
          useValue: { hasRunHealthScan$: () => hasRunHealthScan$ },
        },
        { provide: LogService, useValue: logService },
        { provide: SendService, useValue: { sends$ } },
        { provide: StateProvider, useValue: stateProvider },
      ],
    });
    sut = TestBed.inject(PremiumTrialProgressService);
  });

  afterEach(() => subscription?.unsubscribe());

  it("reports nothing tried for a new account", async () => {
    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      health: false,
      shareViaLink: false,
      sendFiles: false,
    });
  });

  it("counts Health as tried once a scan has been run", async () => {
    hasRunHealthScan$.next(true);

    expect((await firstValueFrom(sut.progress$(userId))).health).toBe(true);
  });

  it("counts share via link as tried when a Send shares an item", async () => {
    sends$.next([send(SendType.Item)]);

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      health: false,
      shareViaLink: true,
      sendFiles: false,
    });
  });

  it("counts send files as tried when a Send carries a file", async () => {
    sends$.next([send(SendType.File)]);

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      health: false,
      shareViaLink: false,
      sendFiles: true,
    });
  });

  it("does not count a text Send, which needs no premium", async () => {
    sends$.next([send(SendType.Text)]);

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      health: false,
      shareViaLink: false,
      sendFiles: false,
    });
  });

  it("emits again when a feature is tried while the hub is watching", async () => {
    const emissions = watch();
    await settle();

    sends$.next([send(SendType.File)]);
    await settle();

    expect(emissions.at(-1)).toEqual({ health: false, shareViaLink: false, sendFiles: true });
  });

  it("remembers a tried feature after its Send is deleted", async () => {
    const emissions = watch();
    sends$.next([send(SendType.Item), send(SendType.File)]);
    await settle();

    sends$.next([]);
    await settle();

    expect(await firstValueFrom(remembered().state$)).toEqual({
      shareViaLink: true,
      sendFiles: true,
    });
    expect(emissions.at(-1)).toEqual({ health: false, shareViaLink: true, sendFiles: true });
  });

  it.each([
    [SendType.Item, { shareViaLink: true, sendFiles: false }],
    [SendType.File, { shareViaLink: false, sendFiles: true }],
  ])("remembers a lone Send of type %i after it is deleted", async (type, expected) => {
    const emissions = watch();
    sends$.next([send(type)]);
    await settle();

    sends$.next([]);
    await settle();

    expect(await firstValueFrom(remembered().state$)).toEqual(expected);
    expect(emissions.at(-1)).toEqual({ health: false, ...expected });
  });

  it("starts from what was remembered on an earlier open of the popup", async () => {
    await remembered().update(() => ({ shareViaLink: true, sendFiles: false }));

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      health: false,
      shareViaLink: true,
      sendFiles: false,
    });
  });

  it("keeps what was remembered through logout", () => {
    expect(PREMIUM_TRIAL_FEATURES_TRIED.clearOn).toEqual([]);
  });

  it("does not write state when nothing new was seen", async () => {
    watch();
    await settle();

    expect(await firstValueFrom(remembered().state$)).toBeNull();
  });

  it("still reports progress, and logs, when it cannot be remembered", async () => {
    jest.spyOn(remembered(), "update").mockRejectedValue(new Error("disk"));
    const emissions = watch();

    sends$.next([send(SendType.File)]);
    await settle();
    // The stream is still alive after the failed write.
    hasRunHealthScan$.next(true);
    await settle();

    expect(emissions.at(-1)).toEqual({ health: true, shareViaLink: false, sendFiles: true });
    expect(logService.error).toHaveBeenCalledWith(
      "The Premium trial's progress could not be remembered.",
      expect.any(Error),
    );
  });

  it.each([
    [SendType.Item, { shareViaLink: false, sendFiles: true }],
    [SendType.File, { shareViaLink: true, sendFiles: false }],
  ])("adds a Send of type %i to what was remembered since the last read", (type, current) => {
    const update = jest.spyOn(remembered(), "update");
    watch();

    sends$.next([send(type)]);

    const [configureState] = update.mock.lastCall!;
    expect(configureState(current, null)).toEqual({ shareViaLink: true, sendFiles: true });
  });

  it("does not credit another account with the active account's Sends", async () => {
    sends$.next([send(SendType.Item), send(SendType.File)]);

    const emissions = watch(otherUserId);
    await settle();

    expect(emissions.at(-1)).toEqual({ health: false, shareViaLink: false, sendFiles: false });
  });
});
