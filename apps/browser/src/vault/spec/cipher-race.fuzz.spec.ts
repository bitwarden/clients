import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { Backend, Channel } from "../../../spec/fake-extension.spec-util";

import {
  cipherId,
  CipherRaceHarness,
  FOLDER,
  Gate,
  OTHER_USER,
  Outcome,
  Recovery,
  USER,
} from "./cipher-race.harness";

/**
 * Random steps in the background and popups, with random work held and released out of order. Once
 * everything is released and unlocked, the views must match the ciphers on disk.
 *
 *   CIPHER_RACE_SEEDS=1000   runs more seeds
 *   CIPHER_RACE_SEED=7       replays one
 */
const DEFAULT_SEEDS = 50;
const MIN_STEPS = 10;
const MAX_STEPS = 25;
/** Steps start up to this far apart, so most start while earlier ones still run. */
const MAX_GAP_MS = 6;
const CIPHERS = 3;

const replay = process.env.CIPHER_RACE_SEED;
const seeds =
  replay != null
    ? [Number(replay)]
    : Array.from({ length: Number(process.env.CIPHER_RACE_SEEDS ?? DEFAULT_SEEDS) }, (_, i) => i);

/** Random numbers a step was generated with, so it runs the same when replayed without others. */
type Step = { name: string; a: number; b: number; gapMs: number };
type Run = (h: CipherRaceHarness, a: number, b: number) => unknown;

const POINTS = [...Object.values(Channel), ...Object.values(Gate)];
const pick = <T>(items: readonly T[], random: number): T =>
  items[Math.floor(random * items.length)];
const viewOf = (n: number, folderId: string | null) =>
  Object.assign(new CipherView(), { id: cipherId(n), name: "edited", edit: true, folderId });
const numberFrom = (random: number) => 1 + Math.floor(random * CIPHERS);
const anyContext = (h: CipherRaceHarness, random: number) =>
  pick([h.background, ...h.popups], random);
/** A locked account cannot save. */
const whenUnlocked =
  (run: Run): Run =>
  (h, a, b) =>
    h.isUnlocked(USER) ? run(h, a, b) : undefined;

/**
 * `Gate.Decrypt` is only released with {@link Outcome.Succeed}: a failed decrypt leaves the list
 * views null, see "list views come back after a failed decrypt" in cipher-race.spec.ts.
 */
const outcomeFor = (point: Channel | Gate, random: number): Outcome =>
  point === Gate.ServerWrite && random < 0.3 ? Outcome.Fail : Outcome.Succeed;

/** Full syncs that have not finished, per harness. */
const syncs = new WeakMap<CipherRaceHarness, number>();
const countSyncs = (h: CipherRaceHarness, change: number) =>
  syncs.set(h, (syncs.get(h) ?? 0) + change);

const STEPS: Record<string, Run> = {
  "notify of a change": (h, a) => {
    const notification = h.changeOnServer(numberFrom(a));
    return h.start(h.background, ({ syncService }) =>
      syncService.syncUpsertCipher(notification, true, USER),
    );
  },
  "notify twice of a change": (h, a) => {
    const notification = h.changeOnServer(numberFrom(a));
    const save = () =>
      h.start(h.background, ({ syncService }) =>
        syncService.syncUpsertCipher(notification, true, USER),
      );
    return [save(), save()];
  },
  "store the server's copy": (h) =>
    h.start(h.background, ({ cipherService }) =>
      cipherService.upsert(Object.values(h.serverData(USER)), USER),
    ),
  "full sync": (h, a) => {
    countSyncs(h, 1);
    return h.start(anyContext(h, a) as typeof h.background, async ({ syncService }) => {
      await syncService.fullSync(true);
      countSyncs(h, -1);
    });
  },
  save: whenUnlocked((h, a, b) =>
    h.start(anyContext(h, a), ({ cipherService }) =>
      cipherService.updateWithServer(viewOf(numberFrom(b), null), USER),
    ),
  ),
  "failing save": whenUnlocked((h, a, b) => {
    h.failNext(Gate.ServerWrite);
    return h.start(anyContext(h, a), ({ cipherService }) =>
      cipherService.updateWithServer(viewOf(numberFrom(b), null), USER),
    );
  }),
  move: whenUnlocked((h, a, b) =>
    h.start(anyContext(h, a), ({ cipherService }) =>
      cipherService.moveManyWithServer([cipherId(numberFrom(b))], FOLDER, USER),
    ),
  ),
  delete: whenUnlocked((h, a, b) =>
    h.start(anyContext(h, a), ({ cipherService }) =>
      cipherService.deleteWithServer(cipherId(numberFrom(b)), USER),
    ),
  ),
  use: (h, a, b) =>
    h.start(anyContext(h, a), ({ cipherService }) =>
      cipherService.updateLastUsedDate(cipherId(numberFrom(b)), USER),
    ),
  "clear the views": (h, a) =>
    h.start(anyContext(h, a), ({ cipherService }) => cipherService.clearCache(USER)),
  lock: (h) => h.startLock(USER),
  unlock: (h) => h.unlock(USER),
  "switch account": (h, a) => h.startSwitch(pick([USER, OTHER_USER], a)),
  "open a popup": (h) => (h.popups.length < 2 ? h.startPopup() : undefined),
  "close a popup": (h, a) => (h.popups.length > 0 ? h.closePopup(pick(h.popups, a)) : undefined),
  // Without popups and not during a sync. See "a popup saves after a service worker restart" and
  // "a service worker restart during a sync keeps the ciphers" in cipher-race.spec.ts.
  "restart the background": (h) => {
    if (h.backend !== Backend.Chrome || (syncs.get(h) ?? 0) > 0) {
      return;
    }
    [...h.popups].forEach((popup) => h.closePopup(popup));
    h.restartBackground();
  },
  hold: (h, a) => h.hold(pick(POINTS, a)),
  "release one": (h, a, b) => {
    const point = pick(POINTS, a);
    h.releaseNext(point, Math.floor(b * h.pending(point)), outcomeFor(point, b));
  },
  release: (h, a, b) => {
    const point = pick(POINTS, a);
    h.release(point, outcomeFor(point, b));
  },
};

/** Mulberry32, https://github.com/cprosche/mulberry32 */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function generate(seed: number): Step[] {
  const random = randomFrom(seed);
  const count = MIN_STEPS + Math.floor(random() * (MAX_STEPS - MIN_STEPS + 1));
  return Array.from({ length: count }, () => ({
    name: pick(Object.keys(STEPS), random()),
    a: random(),
    b: random(),
    gapMs: Math.floor(random() * (MAX_GAP_MS + 1)),
  }));
}

/** Runs `steps` on a new extension. Returns what went wrong. */
async function failureOf(backend: Backend, steps: Step[]): Promise<Error | undefined> {
  const h = await CipherRaceHarness.create(backend, [1, 2, 3]);
  try {
    await h.openPopup();
    for (const { name, a, b, gapMs } of steps) {
      STEPS[name](h, a, b);
      await h.advance(gapMs);
    }
    h.releaseAll();
    // Finishes a lock in progress, which would undo the unlock.
    await h.settle();
    h.unlock(USER);
    // A restart can lose a switch that was not stored yet.
    await h.switchAccount(USER);
    await h.expectConsistent(Recovery.Eventual);
    return undefined;
  } catch (error) {
    return error as Error;
  } finally {
    h.dispose();
  }
}

/** Drops every step the failure does not need. */
async function shorten(backend: Backend, failing: Step[]): Promise<Step[]> {
  let steps = failing;
  for (let i = steps.length - 1; i >= 0; i--) {
    const fewer = steps.filter((_, index) => index !== i);
    if ((await failureOf(backend, fewer)) != null) {
      steps = fewer;
    }
  }
  return steps;
}

const describeStep = ({ name, a, b, gapMs }: Step) =>
  `${name} (${a.toFixed(3)}, ${b.toFixed(3)}), then ${gapMs} ms`;

describe.each(Object.values(Backend))("random cipher races on %s", (backend) => {
  it.each(seeds)(
    "seed %i",
    async (seed) => {
      if ((await failureOf(backend, generate(seed))) == null) {
        return;
      }
      const steps = await shorten(backend, generate(seed));
      const failure = await failureOf(backend, steps);
      throw new Error(
        [`${backend}, seed ${seed}:`, ...steps.map(describeStep), "", failure?.message].join("\n"),
      );
    },
    60_000,
  );
});
