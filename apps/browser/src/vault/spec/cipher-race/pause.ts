/** Work the harness can pause, next to the channels of the fake extension. */
export const Step = Object.freeze({
  Decrypt: "decrypt",
  ServerWrite: "serverWrite",
  ApiReply: "apiReply",
} as const);
export type Step = (typeof Step)[keyof typeof Step];

export const STEP_ERROR = "Failed by the test";

/** How long a step takes when it is not paused. */
const STEP_MS = 1;

type Waiter = { resolve: () => void; reject: (error: Error) => void };

/** Calls of one step, held back until the test finishes or fails them. */
export class StepPause {
  private readonly waiters: Waiter[] = [];

  constructor(private readonly onFinish: () => void) {}

  /** How many calls are held back. */
  get waiting(): number {
    return this.waiters.length;
  }

  wait(): Promise<void> {
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }

  /** Lets one call through and stays paused. A later `index` changes the order. */
  finishNext(index = 0): void {
    const [waiter] = this.waiters.splice(index, 1);
    waiter?.resolve();
  }

  /** Makes one call fail and stays paused. */
  failNext(index = 0): void {
    const [waiter] = this.waiters.splice(index, 1);
    waiter?.reject(new Error(STEP_ERROR));
  }

  /** Lets every call through and ends the pause. */
  finish(): void {
    this.onFinish();

    for (const waiter of this.waiters.splice(0)) {
      waiter.resolve();
    }
  }

  /** Makes every held back call fail and ends the pause. */
  fail(): void {
    this.onFinish();

    for (const waiter of this.waiters.splice(0)) {
      waiter.reject(new Error(STEP_ERROR));
    }
  }
}

/** A step the fakes go through, e.g. a decrypt. */
export class PausableStep {
  private currentPause: StepPause | undefined;
  private failures = 0;

  get isPaused(): boolean {
    return this.currentPause != null;
  }

  async run(): Promise<void> {
    if (this.failures > 0) {
      this.failures--;
      throw new Error(STEP_ERROR);
    }
    if (this.currentPause != null) {
      await this.currentPause.wait();
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, STEP_MS));
  }

  /** Holds back every call. Returns the current pause if there is one. */
  pause(): StepPause {
    this.currentPause ??= new StepPause(() => (this.currentPause = undefined));
    return this.currentPause;
  }

  /** Makes the next call fail. */
  failNext(): void {
    this.failures++;
  }
}
