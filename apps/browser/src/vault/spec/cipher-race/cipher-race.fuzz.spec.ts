import { Backend, Channel, ChannelPause } from "../../../../spec/fake-extension/fake-extension";

import { CipherRaceHarness } from "./cipher-race.harness";
import { Step, StepPause } from "./pause";
import { RaceContext } from "./race-context";
import { OTHER_USER, USER } from "./test-data";

const DEFAULT_SEEDS = 50;
const MIN_ACTIONS = 10;
const MAX_ACTIONS = 25;
/** Actions start up to this far apart, so most start while earlier ones still run. */
const MAX_GAP_MS = 6;
const MAX_POPUPS = 2;
const FAILED_WRITES = 0.3;
const TEST_TIMEOUT_MS = 60_000;

const ITEMS = [1, 2, 3];
const STEPS: string[] = Object.values(Step);
const PAUSABLE = [...Object.values(Step), ...Object.values(Channel)];
/** A port opens before its messages arrive, and they arrive in the order they were sent. */
const IN_ORDER: (Step | Channel)[] = [Channel.ToBackground, Channel.ToPopup];

const ACTION_NAMES = [
  "receiveChange",
  "receiveChangeTwice",
  "replaceAll",
  "sync",
  "save",
  "saveAndFail",
  "moveToFolder",
  "delete",
  "use",
  "clearViews",
  "lock",
  "unlock",
  "switchAccount",
  "openPopup",
  "closePopup",
  "restartBackground",
  "pause",
  "finishOne",
  "finishPause",
] as const;

/** One random action. `who` and `what` are random numbers, so it is the same when run alone. */
type RandomAction = {
  name: (typeof ACTION_NAMES)[number];
  who: number;
  what: number;
  gapMs: number;
};

/**
 * The actions a seed picks from. `who` picks the context, `what` the item or the pause.
 *
 * An action does nothing when it is not possible, e.g. a save while locked.
 */
class RandomRun {
  private readonly pauses = new Map<Step | Channel, StepPause | ChannelPause>();
  private runningSyncs = 0;

  constructor(private readonly harness: CipherRaceHarness) {}

  receiveChange(_who: number, what: number): void {
    void this.harness.background.receiveChange(pick(ITEMS, what));
  }

  receiveChangeTwice(_who: number, what: number): void {
    const notification = this.harness.server.change(pick(ITEMS, what));
    void this.harness.background.receive(notification);
    void this.harness.background.receive(notification);
  }

  replaceAll(): void {
    void this.harness.background.replaceAll();
  }

  sync(who: number): void {
    this.runningSyncs++;
    void this.contextFor(who)
      .sync()
      .then(() => this.runningSyncs--);
  }

  save(who: number, what: number): void {
    if (this.harness.isUnlocked(USER)) {
      void this.contextFor(who).save(pick(ITEMS, what));
    }
  }

  saveAndFail(who: number, what: number): void {
    if (this.harness.isUnlocked(USER)) {
      this.harness.failNext(Step.ServerWrite);
      void this.contextFor(who).save(pick(ITEMS, what));
    }
  }

  moveToFolder(who: number, what: number): void {
    if (this.harness.isUnlocked(USER)) {
      void this.contextFor(who).moveToFolder(pick(ITEMS, what));
    }
  }

  delete(who: number, what: number): void {
    if (this.harness.isUnlocked(USER)) {
      void this.contextFor(who).delete(pick(ITEMS, what));
    }
  }

  use(who: number, what: number): void {
    void this.contextFor(who).use(pick(ITEMS, what));
  }

  clearViews(who: number): void {
    void this.contextFor(who).clearViews();
  }

  lock(): void {
    void this.harness.lock();
  }

  unlock(): void {
    this.harness.unlock();
  }

  switchAccount(who: number): void {
    void this.harness.switchAccount(pick([USER, OTHER_USER], who));
  }

  openPopup(): void {
    if (this.harness.popups.length < MAX_POPUPS) {
      this.harness.startPopup();
    }
  }

  closePopup(who: number): void {
    if (this.harness.popups.length > 0) {
      this.harness.closePopup(pick(this.harness.popups, who));
    }
  }

  /**
   * Closes the popups first and does nothing during a sync. See the known bugs "saves in a popup
   * that outlived the service worker" and "keeps the items when the service worker restarts during
   * a sync" in cipher-race.spec.ts.
   */
  restartBackground(): void {
    if (this.harness.backend !== Backend.Chrome || this.runningSyncs > 0) {
      return;
    }

    for (const popup of [...this.harness.popups]) {
      this.harness.closePopup(popup);
    }
    this.harness.restartBackground();
  }

  pause(_who: number, what: number): void {
    const paused = pick(PAUSABLE, what);
    if (isStep(paused)) {
      this.pauses.set(paused, this.harness.pause(paused));
    } else {
      this.pauses.set(paused, this.harness.pauseChannel(paused));
    }
  }

  /**
   * Only writes fail, not decrypts. See the known bug "shows the items again after a failed
   * decrypt" in cipher-race.spec.ts.
   */
  finishOne(who: number, what: number): void {
    if (this.pauses.size === 0) {
      return;
    }

    const [paused, pause] = pick([...this.pauses], who);
    const index = IN_ORDER.includes(paused) ? 0 : Math.floor(what * pause.waiting);
    if (paused === Step.ServerWrite && pause instanceof StepPause && what < FAILED_WRITES) {
      pause.failNext(index);
      return;
    }
    pause.finishNext(index);
  }

  finishPause(who: number): void {
    if (this.pauses.size === 0) {
      return;
    }

    const [paused, pause] = pick([...this.pauses], who);
    this.pauses.delete(paused);
    pause.finish();
  }

  /** Ends every pause and leaves the account unlocked and active. */
  async finishAll(): Promise<void> {
    for (const pause of this.pauses.values()) {
      pause.finish();
    }
    this.pauses.clear();

    // Finishes a lock in progress, which would undo the unlock.
    await this.harness.settle();
    this.harness.unlock();
    // A restart can lose a switch that was not stored yet.
    await this.harness.finish(this.harness.switchAccount(USER));
  }

  private contextFor(who: number): RaceContext {
    return pick([this.harness.background, ...this.harness.popups], who);
  }
}

function isStep(paused: Step | Channel): paused is Step {
  return STEPS.includes(paused);
}

function pick<T>(choices: readonly T[], random: number): T {
  return choices[Math.floor(random * choices.length)];
}

/** Mulberry32, https://github.com/cprosche/mulberry32 */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

function createActions(seed: number): RandomAction[] {
  const random = createRandom(seed);
  const count = MIN_ACTIONS + Math.floor(random() * (MAX_ACTIONS - MIN_ACTIONS + 1));

  const actions: RandomAction[] = [];
  for (let i = 0; i < count; i++) {
    actions.push({
      name: pick(ACTION_NAMES, random()),
      who: random(),
      what: random(),
      gapMs: Math.floor(random() * (MAX_GAP_MS + 1)),
    });
  }
  return actions;
}

/** Runs `actions` on a new extension. Returns what went wrong. */
async function findFailure(backend: Backend, actions: RandomAction[]): Promise<Error | undefined> {
  const harness = await CipherRaceHarness.create(backend, ITEMS);
  try {
    await harness.openPopup();

    const run = new RandomRun(harness);
    for (const { name, who, what, gapMs } of actions) {
      run[name](who, what);
      await harness.advance(gapMs);
    }
    await run.finishAll();

    await harness.expectViewsMatchDiskAfterRecovery();
    return undefined;
  } catch (error) {
    return error as Error;
  } finally {
    harness.dispose();
  }
}

/** Drops every action the failure does not need. */
async function shorten(backend: Backend, failing: RandomAction[]): Promise<RandomAction[]> {
  let actions = failing;
  for (let i = failing.length - 1; i >= 0; i--) {
    const fewer = actions.filter((_action, index) => index !== i);
    if ((await findFailure(backend, fewer)) != null) {
      actions = fewer;
    }
  }
  return actions;
}

function describeAction({ name, who, what, gapMs }: RandomAction): string {
  return `${name}(${who.toFixed(3)}, ${what.toFixed(3)}), then ${gapMs} ms`;
}

function seedsToRun(): number[] {
  const replayedSeed = process.env.CIPHER_RACE_SEED;
  if (replayedSeed != null) {
    return [Number(replayedSeed)];
  }

  const count = Number(process.env.CIPHER_RACE_SEEDS ?? DEFAULT_SEEDS);
  return Array.from({ length: count }, (_value, seed) => seed);
}

/**
 * Random actions in the background and popups, with random work paused and finished out of order.
 * Once everything is finished and unlocked, the views must match the ciphers on disk.
 *
 *   CIPHER_RACE_SEEDS=1000   runs more seeds
 *   CIPHER_RACE_SEED=7       replays one
 */
describe.each(Object.values(Backend))("random cipher races on %s", (backend) => {
  it.each(seedsToRun())(
    "shows the items on disk after seed %i",
    async (seed) => {
      const actions = createActions(seed);
      if ((await findFailure(backend, actions)) == null) {
        return;
      }

      // Report the shortest list of actions that still fails
      const shortened = await shorten(backend, actions);
      const failure = await findFailure(backend, shortened);
      const lines = [`${backend}, seed ${seed}:`, ...shortened.map(describeAction)];
      throw new Error([...lines, "", failure?.message].join("\n"));
    },
    TEST_TIMEOUT_MS,
  );
});
