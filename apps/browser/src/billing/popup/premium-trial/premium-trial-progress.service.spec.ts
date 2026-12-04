import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom, of, Subscription } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { Send } from "@bitwarden/common/tools/send/models/domain/send";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { StateProvider } from "@bitwarden/state";

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

import {
  PREMIUM_TRIAL_FEATURES_TRIED,
  PremiumTrialFeature,
  PremiumTrialProgress,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";

describe("PremiumTrialProgressService", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;
  const otherUserId = "00000000-0000-0000-0000-000000000002" as UserId;

  let sends$: BehaviorSubject<Send[]>;
  let hasRunHealthScan$: BehaviorSubject<boolean>;
  let healthEnabled$: BehaviorSubject<boolean>;
  let sharingEnabled$: BehaviorSubject<boolean>;
  let stateProvider: FakeStateProvider;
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
    healthEnabled$ = new BehaviorSubject<boolean>(true);
    sharingEnabled$ = new BehaviorSubject<boolean>(true);
    const accountService = mockAccountServiceWith(userId);
    stateProvider = new FakeStateProvider(accountService);

    TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: accountService },
        {
          provide: HealthAccessService,
          useValue: {
            hasRunHealthScan$: () => hasRunHealthScan$,
            healthEnabled$: () => healthEnabled$,
          },
        },
        {
          provide: ConfigService,
          useValue: {
            getFeatureFlag$: (flag: FeatureFlag) =>
              flag === FeatureFlag.PM34203TemporaryItemSharing ? sharingEnabled$ : of(false),
          },
        },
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

  it("starts from what was remembered on an earlier open of the popup", async () => {
    await remembered().update(() => ({ shareViaLink: true, sendFiles: false }));

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      health: false,
      shareViaLink: true,
      sendFiles: false,
    });
  });

  it("does not write state when nothing new was seen", async () => {
    watch();
    await settle();

    expect(await firstValueFrom(remembered().state$)).toBeNull();
  });

  it("does not credit another account with the active account's Sends", async () => {
    sends$.next([send(SendType.Item), send(SendType.File)]);

    const emissions = watch(otherUserId);
    await settle();

    expect(emissions.at(-1)).toEqual({ health: false, shareViaLink: false, sendFiles: false });
  });

  describe("availableFeatures$", () => {
    const { Health, ShareViaLink, SendFiles } = PremiumTrialFeature;
    const available = () => firstValueFrom(sut.availableFeatures$(userId));

    it("offers all three, in the order the trial introduces them", async () => {
      expect(await available()).toEqual([Health, ShareViaLink, SendFiles]);
    });

    it("leaves out Health when the user cannot open it", async () => {
      // Health is behind its own flag and organization rules. Its route guard would bounce them.
      healthEnabled$.next(false);

      expect(await available()).toEqual([ShareViaLink, SendFiles]);
    });

    it("leaves out share via link while its feature flag is off", async () => {
      // No item's menu offers "Share via link" then, so there is nothing to try.
      sharingEnabled$.next(false);

      expect(await available()).toEqual([Health, SendFiles]);
    });
  });
});
