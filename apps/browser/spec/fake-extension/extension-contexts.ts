import { AsyncLocalStorage } from "node:async_hooks";
import { setImmediate } from "node:timers";

export const ContextKind = Object.freeze({
  Background: "background",
  Popup: "popup",
} as const);
export type ContextKind = (typeof ContextKind)[keyof typeof ContextKind];

/** A page of the extension, or its background. */
export type Context = Readonly<{ id: number; kind: ContextKind }>;

export const Channel = Object.freeze({
  Message: "message",
  Response: "response",
  ToBackground: "toBackground",
  ToPopup: "toPopup",
  Storage: "storage",
} as const);
export type Channel = (typeof Channel)[keyof typeof Channel];

export type Callback = (...args: any[]) => unknown;

/** Every delivery and storage call takes this long, so work can start in the middle of other work. */
const LATENCY_MS = 1;

/** Messages cross a process boundary: receivers get a copy. */
export function copy<T>(value: T): T {
  if (value === undefined) {
    return value;
  }

  return JSON.parse(JSON.stringify(value)) as T;
}

/** Deliveries of one channel, held back until the test lets them through. */
export class ChannelPause {
  private readonly deliveries: (() => void)[] = [];

  constructor(private readonly onFinish: () => void) {}

  /** How many deliveries are held back. */
  get waiting(): number {
    return this.deliveries.length;
  }

  add(delivery: () => void): void {
    this.deliveries.push(delivery);
  }

  /** Lets one delivery through and stays paused. A later `index` changes the order. */
  finishNext(index = 0): void {
    const [delivery] = this.deliveries.splice(index, 1);
    delivery?.();
  }

  /** Lets everything through, in order, and ends the pause. */
  finish(): void {
    this.onFinish();

    for (const delivery of this.deliveries.splice(0)) {
      delivery();
    }
  }
}

/**
 * Tracks which context the running code belongs to, through promises and timers, and delivers work
 * from one context to another.
 */
export class ExtensionContexts {
  private readonly running = new AsyncLocalStorage<Context | undefined>();
  private readonly closed = new Set<Context>();
  private readonly closeCallbacks = new Map<Context, (() => void)[]>();
  private readonly pauses = new Map<Channel, ChannelPause>();
  private nextId = 0;

  get current(): Context | undefined {
    return this.running.getStore();
  }

  get isCurrentClosed(): boolean {
    return this.isClosed(this.current);
  }

  open(kind: ContextKind): Context {
    return Object.freeze({ id: this.nextId++, kind });
  }

  isClosed(context: Context | undefined): boolean {
    return context != null && this.closed.has(context);
  }

  /** Ends a context like closing its page: its timers, listeners and ports are gone. */
  close(context: Context): void {
    this.closed.add(context);

    const callbacks = this.closeCallbacks.get(context) ?? [];
    this.closeCallbacks.delete(context);
    for (const callback of callbacks) {
      callback();
    }
  }

  onClose(context: Context, callback: () => void): void {
    const callbacks = this.closeCallbacks.get(context) ?? [];
    this.closeCallbacks.set(context, [...callbacks, callback]);
  }

  /** Runs `action` as code of `context`. Everything it schedules stays in that context. */
  run<T>(context: Context | undefined, action: () => T): T {
    return this.running.run(context, action);
  }

  /** Runs `action` in `context` after the time a delivery takes. */
  schedule(context: Context | undefined, action: () => void): void {
    this.run(context, () => setTimeout(action, LATENCY_MS));
  }

  /** Runs `action` in `receiver` once `channel` delivers it. */
  deliver(channel: Channel, receiver: Context | undefined, action: () => void): void {
    const pause = this.pauses.get(channel);
    if (pause != null) {
      pause.add(() => this.schedule(receiver, action));
      return;
    }

    this.schedule(receiver, action);
  }

  isPaused(channel: Channel): boolean {
    return this.pauses.has(channel);
  }

  /** Holds back the deliveries of `channel`. Returns the current pause if there is one. */
  pause(channel: Channel): ChannelPause {
    const current = this.pauses.get(channel);
    if (current != null) {
      return current;
    }

    const pause = new ChannelPause(() => this.pauses.delete(channel));
    this.pauses.set(channel, pause);
    return pause;
  }

  /**
   * Passes `ms` in steps of `stepMs` and finishes all promise callbacks after each. Jest's own async
   * variants wait for a real timer per step, which is slower.
   */
  async advance(ms: number, stepMs = 1): Promise<void> {
    for (let passed = 0; passed < ms; passed += stepMs) {
      jest.advanceTimersByTime(stepMs);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }

  /** Makes timers and promise callbacks keep their context. Returns what undoes it. */
  install(): () => void {
    jest.useFakeTimers();
    const bind = (callback: unknown) => this.bind(callback);
    const bindTimer = (callback: Callback) => this.bindTimer(callback);
    const { setTimeout: fakeTimeout, setInterval: fakeInterval } = global;
    const originalThen = Promise.prototype.then;

    global.setTimeout = function (callback: Callback, ms?: number, ...args: any[]) {
      return fakeTimeout(bindTimer(callback), ms, ...args);
    } as typeof setTimeout;
    global.setInterval = function (callback: Callback, ms?: number, ...args: any[]) {
      return fakeInterval(bindTimer(callback), ms, ...args);
    } as typeof setInterval;
    // zone.js runs queued promise callbacks of all contexts in one microtask, which has the context
    // of whichever callback came first.
    Promise.prototype.then = function (this: Promise<unknown>, onFulfilled: any, onRejected: any) {
      return originalThen.call(this, bind(onFulfilled), bind(onRejected));
    } as typeof originalThen;

    return () => {
      Promise.prototype.then = originalThen;
      global.setTimeout = fakeTimeout;
      global.setInterval = fakeInterval;
      jest.useRealTimers();
    };
  }

  private bind(callback: any): any {
    if (typeof callback !== "function") {
      return callback;
    }

    const context = this.current;
    return (...args: unknown[]) => this.run(context, () => callback(...args));
  }

  private bindTimer(callback: Callback): Callback {
    const context = this.current;
    return (...args) => {
      if (this.isClosed(context)) {
        return;
      }

      this.run(context, () => callback(...args));
    };
  }
}
