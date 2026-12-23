import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, defer, firstValueFrom, of, Subscription } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { Send } from "@bitwarden/common/tools/send/models/domain/send";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherListView } from "@bitwarden/sdk-internal";
import { SendPolicyService } from "@bitwarden/send-ui";
import { StateProvider } from "@bitwarden/state";

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

import {
  PREMIUM_TRIAL_FEATURES_TRIED,
  PremiumTrialFeaturesTried,
  PremiumTrialTourStop,
  PremiumTrialProgress,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";

describe("PremiumTrialProgressService", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;
  const otherUserId = "00000000-0000-0000-0000-000000000002" as UserId;
  const organizationId = "organization-1" as unknown as CipherListView["organizationId"];

  let sends$: BehaviorSubject<Send[]>;
  let listViews$: BehaviorSubject<CipherListView[] | null>;
  let hasRunHealthScan$: BehaviorSubject<boolean>;
  let healthEnabled$: BehaviorSubject<boolean>;
  let sharingEnabled$: BehaviorSubject<boolean>;
  let allowedSendTypes$: BehaviorSubject<SendType[]>;
  let disableSend$: BehaviorSubject<boolean>;
  let whoCanAccess$: BehaviorSubject<WhoCanAccessType | null>;
  let stateProvider: FakeStateProvider;
  let logService: MockProxy<LogService>;
  let sut: PremiumTrialProgressService;
  let subscription: Subscription | undefined;
  /** How many times the items have been subscribed to. */
  let itemReadings: number;

  const send = (type: SendType) => ({ type }) as Send;
  /** Decrypted list views of the user's items, secure notes unless a type is given. */
  const items = (...views: Partial<CipherListView>[]) =>
    views.map((view) => ({ type: "secureNote", ...view })) as CipherListView[];
  const loginType = (login: { totp?: string; username?: string }) =>
    ({ login }) as CipherListView["type"];
  const nothingTried: PremiumTrialProgress = {
    health: false,
    shareViaLink: false,
    sendFiles: false,
    fileAttachments: false,
    archive: false,
    verificationCodes: false,
  };
  const remembered = () => stateProvider.getUser(userId, PREMIUM_TRIAL_FEATURES_TRIED);

  /** Subscribes as the hub does and returns the emissions so far. */
  const watch = (id = userId) => {
    const emissions: PremiumTrialProgress[] = [];
    subscription = sut.progress$(id).subscribe((progress) => emissions.push(progress));
    return emissions;
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    itemReadings = 0;
    sends$ = new BehaviorSubject<Send[]>([]);
    listViews$ = new BehaviorSubject<CipherListView[] | null>([]);
    hasRunHealthScan$ = new BehaviorSubject<boolean>(false);
    healthEnabled$ = new BehaviorSubject<boolean>(true);
    sharingEnabled$ = new BehaviorSubject<boolean>(true);
    allowedSendTypes$ = new BehaviorSubject<SendType[]>([
      SendType.Text,
      SendType.File,
      SendType.Item,
    ]);
    disableSend$ = new BehaviorSubject<boolean>(false);
    whoCanAccess$ = new BehaviorSubject<WhoCanAccessType | null>(null);
    const accountService = mockAccountServiceWith(userId);
    stateProvider = new FakeStateProvider(accountService);
    logService = mock<LogService>();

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
        {
          provide: CipherService,
          useValue: {
            cipherListViews$: (id: UserId) =>
              defer(() => {
                itemReadings++;
                return id === userId ? listViews$ : of([]);
              }),
          },
        },
        { provide: LogService, useValue: logService },
        {
          provide: SendPolicyService,
          useValue: { allowedSendTypes$, disableSend$, whoCanAccess$ },
        },
        { provide: SendService, useValue: { sends$ } },
        { provide: StateProvider, useValue: stateProvider },
      ],
    });
    sut = TestBed.inject(PremiumTrialProgressService);
  });

  afterEach(() => subscription?.unsubscribe());

  it("reports nothing tried for a new account", async () => {
    expect(await firstValueFrom(sut.progress$(userId))).toEqual(nothingTried);
  });

  it("counts Health as tried once a scan has been run", async () => {
    hasRunHealthScan$.next(true);

    expect((await firstValueFrom(sut.progress$(userId))).health).toBe(true);
  });

  it("counts share via link as tried when a Send shares an item", async () => {
    sends$.next([send(SendType.Item)]);

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      ...nothingTried,
      shareViaLink: true,
    });
  });

  it("counts send files as tried when a Send carries a file", async () => {
    sends$.next([send(SendType.File)]);

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      ...nothingTried,
      sendFiles: true,
    });
  });

  it("does not count a text Send, which needs no premium", async () => {
    sends$.next([send(SendType.Text)]);

    expect(await firstValueFrom(sut.progress$(userId))).toEqual(nothingTried);
  });

  it("emits again when a feature is tried while the hub is watching", async () => {
    const emissions = watch();
    await settle();

    sends$.next([send(SendType.File)]);
    await settle();

    expect(emissions.at(-1)).toEqual({ ...nothingTried, sendFiles: true });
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
      fileAttachments: false,
      archive: false,
      verificationCodes: false,
    });
    expect(emissions.at(-1)).toEqual({ ...nothingTried, shareViaLink: true, sendFiles: true });
  });

  it("counts file attachments as tried when an item has an attachment", async () => {
    listViews$.next(items({}, { attachments: 1 }));

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      ...nothingTried,
      fileAttachments: true,
    });
  });

  it("does not count an item with no attachments", async () => {
    listViews$.next(items({ attachments: 0 }));

    expect(await firstValueFrom(sut.progress$(userId))).toEqual(nothingTried);
  });

  it("does not count an attachment on an organization's item", async () => {
    listViews$.next(items({ organizationId, attachments: 1 }));

    expect((await firstValueFrom(sut.progress$(userId))).fileAttachments).toBe(false);
  });

  it("counts an organization's item that this user archived", async () => {
    listViews$.next(items({ organizationId, archivedDate: "2026-12-01T00:00:00Z" }));

    expect((await firstValueFrom(sut.progress$(userId))).archive).toBe(true);
  });

  it("counts archive as tried when an item is archived", async () => {
    listViews$.next(items({}, { archivedDate: "2026-12-01T00:00:00Z" }));

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({ ...nothingTried, archive: true });
  });

  it("counts verification codes as tried when a login has an authenticator key", async () => {
    listViews$.next(items({ type: loginType({ totp: "2.encrypted" }) }));

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      ...nothingTried,
      verificationCodes: true,
    });
  });

  it("does not count a login without an authenticator key", async () => {
    listViews$.next(items({ type: loginType({ username: "user" }) }));

    expect((await firstValueFrom(sut.progress$(userId))).verificationCodes).toBe(false);
  });

  it("counts an authenticator key on an organization's item when the organization does not provide codes", async () => {
    listViews$.next(
      items({
        organizationId,
        organizationUseTotp: false,
        type: loginType({ totp: "2.encrypted" }),
      }),
    );

    expect((await firstValueFrom(sut.progress$(userId))).verificationCodes).toBe(true);
  });

  it("does not count an authenticator key on an item whose organization provides codes", async () => {
    listViews$.next(
      items({
        organizationId,
        organizationUseTotp: true,
        type: loginType({ totp: "2.encrypted" }),
      }),
    );

    expect((await firstValueFrom(sut.progress$(userId))).verificationCodes).toBe(false);
  });

  it("remembers verification codes after the item is deleted", async () => {
    const emissions = watch();
    listViews$.next(items({ type: loginType({ totp: "2.encrypted" }) }));
    await settle();

    listViews$.next([]);
    await settle();

    expect(emissions.at(-1)).toEqual({ ...nothingTried, verificationCodes: true });
  });

  it("remembers file attachments and archive after the item is restored or deleted", async () => {
    const emissions = watch();
    listViews$.next(items({ archivedDate: "2026-12-01T00:00:00Z" }, { attachments: 1 }));
    await settle();

    listViews$.next([]);
    await settle();

    expect(emissions.at(-1)).toEqual({ ...nothingTried, fileAttachments: true, archive: true });
  });

  it("keeps what was tried while the items cannot be decrypted", async () => {
    const emissions = watch();
    listViews$.next(items({ archivedDate: "2026-12-01T00:00:00Z" }));
    await settle();

    listViews$.next(null);
    await settle();

    expect(emissions.at(-1)).toEqual({ ...nothingTried, archive: true });
  });

  it("reads a record written before file attachments and archive were tracked", async () => {
    await remembered().update(() => ({ shareViaLink: true, sendFiles: true }));

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      ...nothingTried,
      shareViaLink: true,
      sendFiles: true,
    });
  });

  it("does not credit another account with this account's items", async () => {
    listViews$.next(items({ archivedDate: "2026-12-01T00:00:00Z" }));

    const emissions = watch(otherUserId);
    await settle();

    expect(emissions.at(-1)).toEqual(nothingTried);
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

    expect(await firstValueFrom(remembered().state$)).toEqual({
      fileAttachments: false,
      archive: false,
      verificationCodes: false,
      ...expected,
    });
    expect(emissions.at(-1)).toEqual({ ...nothingTried, ...expected });
  });

  it("starts from what was remembered on an earlier open of the popup", async () => {
    await remembered().update(() => ({ shareViaLink: true, sendFiles: false }));

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      ...nothingTried,
      shareViaLink: true,
    });
  });

  it("reads a user's items once for everything that watches their progress", async () => {
    const hub = sut.progress$(userId).subscribe();
    const tour = sut.progress$(userId).subscribe();
    await settle();

    expect(itemReadings).toBe(1);
    hub.unsubscribe();
    tour.unsubscribe();
  });

  it("gives a watcher that arrives later the progress so far", async () => {
    sends$.next([send(SendType.File)]);
    watch();
    await settle();

    expect(await firstValueFrom(sut.progress$(userId))).toEqual({
      ...nothingTried,
      sendFiles: true,
    });
    expect(itemReadings).toBe(1);
  });

  it("watches each user separately", async () => {
    listViews$.next(items({ archivedDate: "2026-12-01T00:00:00Z" }));

    const mine = await firstValueFrom(sut.progress$(userId));
    const theirs = await firstValueFrom(sut.progress$(otherUserId));

    expect(mine.archive).toBe(true);
    expect(theirs.archive).toBe(false);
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

    expect(emissions.at(-1)).toEqual({ ...nothingTried, health: true, sendFiles: true });
    expect(logService.error).toHaveBeenCalledWith(
      "The Premium trial's progress could not be remembered.",
      expect.any(Error),
    );
  });

  it.each([
    ["shareViaLink", SendType.Item],
    ["sendFiles", SendType.File],
  ])("adds %s to what was remembered since the last read", (feature, type) => {
    const allTried: PremiumTrialFeaturesTried = {
      shareViaLink: true,
      sendFiles: true,
      fileAttachments: true,
      archive: true,
      verificationCodes: true,
    };
    const update = jest.spyOn(remembered(), "update");
    watch();

    sends$.next([send(type)]);

    const [configureState] = update.mock.lastCall!;
    expect(configureState({ ...allTried, [feature]: false }, null)).toEqual(allTried);
  });

  it("does not credit another account with the active account's Sends", async () => {
    sends$.next([send(SendType.Item), send(SendType.File)]);

    const emissions = watch(otherUserId);
    await settle();

    expect(emissions.at(-1)).toEqual(nothingTried);
  });

  describe("availableFeatures$", () => {
    const { Health, ShareViaLink, SendFiles } = PremiumTrialTourStop;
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

    it("leaves out share via link and send files when a policy turns Send off", async () => {
      // The Send tab is not shown then, and sharing by link is itself a Send.
      disableSend$.next(true);

      expect(await available()).toEqual([Health]);
    });

    it("offers only the Send features the policy's Send types allow", async () => {
      allowedSendTypes$.next([SendType.Text]);

      expect(await available()).toEqual([Health]);

      allowedSendTypes$.next([SendType.Text, SendType.File]);

      expect(await available()).toEqual([Health, SendFiles]);

      allowedSendTypes$.next([SendType.Text, SendType.Item]);

      expect(await available()).toEqual([Health, ShareViaLink]);
    });

    it("leaves out share via link when a policy requires a password on Sends", async () => {
      whoCanAccess$.next(WhoCanAccessType.PasswordProtected);

      expect(await available()).toEqual([Health, SendFiles]);
    });
  });
});
