import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { LogService } from "@bitwarden/logging";
import { StateEventRegistrarService } from "@bitwarden/state";
import {
  DefaultActiveUserStateProvider,
  DefaultGlobalStateProvider,
  DefaultSingleUserStateProvider,
  DefaultStateProvider,
  InlineDerivedStateProvider,
} from "@bitwarden/state-internal";
import { SerializedMemoryStorageService, StorageServiceProvider } from "@bitwarden/storage-core";

import { GENERATOR_DISK, UserKeyDefinition } from "../../platform/state";
import { UserId } from "../../types/guid";
import { disabledSemanticLoggerProvider } from "../log";

import { UserStateSubject } from "./user-state-subject";

const userId = "00000000-0000-4000-8000-000000000001" as UserId;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

type Settings = { length: number };
const SETTINGS = new UserKeyDefinition<Settings>(GENERATOR_DISK, "settings", {
  deserializer: (s) => s,
  clearOn: [],
});
const MAX = 128;
const atMostMax = {
  constraints: { length: { max: MAX } },
  adjust: (s: Settings) => ({ length: Math.min(s.length, MAX) }),
  fix: (s: Settings) => s,
};

describe("UserStateSubject on storage that reports unchanged writes", () => {
  it("emits the constrained value again when an out-of-range value is entered at the limit", async () => {
    const log = mock<LogService>();
    const storage = new StorageServiceProvider(
      new SerializedMemoryStorageService(),
      new SerializedMemoryStorageService(),
    );
    const singleUser = new DefaultSingleUserStateProvider(
      storage,
      mock<StateEventRegistrarService>(),
      log,
    );
    const state = new DefaultStateProvider(
      new DefaultActiveUserStateProvider({ activeUserId$: of(userId) }, singleUser),
      singleUser,
      new DefaultGlobalStateProvider(storage, log),
      new InlineDerivedStateProvider(),
    );
    await state.setUserState(SETTINGS, { length: MAX }, userId);
    const subject = new UserStateSubject<Settings>(
      SETTINGS,
      {
        encryptor: { userEncryptor$: () => new BehaviorSubject({ userId, encryptor: {} }) },
        state,
        log: disabledSemanticLoggerProvider,
        now: () => 0,
      } as any,
      {
        account$: new BehaviorSubject({ id: userId } as any),
        constraints$: new BehaviorSubject(atMostMax as any),
      },
    );
    const emissions: Settings[] = [];
    subject.subscribe((s) => emissions.push(s));
    await settle();
    expect(emissions).toEqual([{ length: MAX }]);

    subject.next({ length: 999 });
    await settle();

    expect(emissions).toEqual([{ length: MAX }, { length: MAX }]);
  });
});
