import { AgentOutcomeStatus, AgentRequester } from "../models/agent-request";

import { AgentDenialLimiter } from "./agent-denial-limiter";

const requester = (overrides: Partial<AgentRequester["app"]> = {}): AgentRequester => ({
  app: {
    pid: 1,
    name: "agent",
    exe: "/usr/bin/agent",
    signer: { kind: "developerId", id: "TEAM1", valid: true },
    ...overrides,
  },
  chain: [],
  bundledCli: false,
});

describe("AgentDenialLimiter", () => {
  let limiter: AgentDenialLimiter;
  const denyTimes = (r: AgentRequester, n: number, status: AgentOutcomeStatus = "denied") =>
    Array.from({ length: n }, () => limiter.record(r, status));

  beforeEach(() => {
    jest.useFakeTimers();
    limiter = new AgentDenialLimiter();
  });

  afterEach(() => jest.useRealTimers());

  it("does not block before the third denial", () => {
    const r = requester();

    expect(denyTimes(r, 2)).toEqual([false, false]);
    expect(limiter.isBlocked(r)).toBe(false);
  });

  it("blocks on the third denial and reports it once", () => {
    const r = requester();

    expect(denyTimes(r, 3)).toEqual([false, false, true]);
    expect(limiter.isBlocked(r)).toBe(true);
  });

  it("counts timeouts as denials", () => {
    const r = requester();
    limiter.record(r, AgentOutcomeStatus.Denied);
    limiter.record(r, AgentOutcomeStatus.Timeout);

    expect(limiter.record(r, AgentOutcomeStatus.Timeout)).toBe(true);
  });

  it.each(["approved", "disabled", "error", "locked", "notFound"] as const)(
    "does not count %s",
    (status) => {
      const r = requester();

      denyTimes(r, 5, status);

      expect(limiter.isBlocked(r)).toBe(false);
    },
  );

  it("forgets denials older than a minute", () => {
    const r = requester();
    denyTimes(r, 2);
    jest.advanceTimersByTime(60_000);

    limiter.record(r, AgentOutcomeStatus.Denied);

    expect(limiter.isBlocked(r)).toBe(false);
  });

  it("unblocks after five minutes", () => {
    const r = requester();
    denyTimes(r, 3);

    jest.advanceTimersByTime(5 * 60_000 - 1);
    expect(limiter.isBlocked(r)).toBe(true);
    jest.advanceTimersByTime(1);
    expect(limiter.isBlocked(r)).toBe(false);
  });

  it("starts counting afresh after a block ends", () => {
    const r = requester();
    denyTimes(r, 3);
    jest.advanceTimersByTime(5 * 60_000);

    denyTimes(r, 2);

    expect(limiter.isBlocked(r)).toBe(false);
  });

  it("blocks only the requester that was denied", () => {
    denyTimes(requester(), 3);

    expect(
      limiter.isBlocked(requester({ signer: { kind: "developerId", id: "T2", valid: true } })),
    ).toBe(false);
  });

  it("treats a verified signer as one requester across executables", () => {
    denyTimes(requester({ exe: "/a" }), 3);

    expect(limiter.isBlocked(requester({ exe: "/b" }))).toBe(true);
  });

  it("tells unverified requesters apart by executable", () => {
    const unsigned = (exe: string) => requester({ exe, signer: undefined });
    denyTimes(unsigned("/a"), 3);

    expect(limiter.isBlocked(unsigned("/a"))).toBe(true);
    expect(limiter.isBlocked(unsigned("/b"))).toBe(false);
  });

  it("clears every block", () => {
    const r = requester();
    denyTimes(r, 3);

    limiter.clear();

    expect(limiter.isBlocked(r)).toBe(false);
  });
});
