import {
  isUriMatcherError,
  uri_regex_matches,
  uri_regex_matches_batch,
  uri_regex_matches_targets,
  UriMatcherError,
  validate_uri_regex,
} from "@bitwarden/sdk-internal";

import { LogService } from "../../platform/abstractions/log.service";
import { SdkLoadService } from "../../platform/abstractions/sdk/sdk-load.service";

/** Why a regular-expression pattern can't be saved. */
export type RegexValidationError = UriMatcherError["variant"];

/** Evaluates regular expressions with bounded cost, such as URI match rules and field names. */
export interface BoundedRegexMatcher {
  /** Returns whether `target` matches `pattern`, case-insensitively. Unusable patterns never match. */
  matches(pattern: string, target: string): boolean;
  /** Like `matches`, but `undefined` when the pattern can't be evaluated against `target`. */
  tryMatch(pattern: string, target: string): boolean | undefined;
  /** Evaluates `pattern` against every target in one call, so later `matches` calls are lookups. */
  primeTargets(pattern: string, targets: Iterable<string>): void;
}

/** Used when the SDK is unavailable: regular-expression rules never match. */
export const NO_REGEX_MATCHES: BoundedRegexMatcher = {
  matches: () => false,
  tryMatch: () => undefined,
  primeTargets: () => {},
};

/**
 * Evaluates regular expressions in the SDK, which caps pattern and target length,
 * rejects patterns whose matching cost can't be bounded, and bounds match time.
 *
 * Only construct this once the SDK has loaded. Unexpected SDK errors fail only regex results.
 */
export class SdkBoundedRegexMatcher implements BoundedRegexMatcher {
  private primedTarget: string | undefined;
  private primedResults = new Map<string, boolean>();
  private primedTargetResults = new Map<string, Map<string, boolean>>();

  /** Without `logService`, unexpected SDK errors are not logged. */
  constructor(private readonly logService?: LogService) {}

  /** Waits for the SDK's WASM to load; these functions don't need an SDK client. */
  static async create(logService: LogService): Promise<SdkBoundedRegexMatcher> {
    await SdkLoadService.Ready;
    return new SdkBoundedRegexMatcher(logService);
  }

  /**
   * Evaluates `patterns` against `target` in batches, so later `matches` calls are lookups. Each
   * batch is time-bounded by the SDK; patterns it skips are retried after yielding to the event loop.
   */
  async prime(patterns: Iterable<string>, target: string): Promise<void> {
    this.primedTarget = target;
    this.primedResults = new Map();

    let pending = [...new Set(patterns)];
    while (pending.length > 0) {
      let results;
      try {
        results = uri_regex_matches_batch(pending, target);
      } catch (e) {
        // An oversized target matches no pattern, as in `matches`.
        if (isUriMatcherError(e) && e.variant === "TargetTooLong") {
          pending.forEach((pattern) => this.primedResults.set(pattern, false));
          return;
        }
        this.logUnexpectedError();
        pending.forEach((pattern) => this.primedResults.set(pattern, false));
        return;
      }

      const skipped: string[] = [];
      pending.forEach((pattern, i) => {
        if (results[i] === "Skipped") {
          skipped.push(pattern);
        } else {
          this.primedResults.set(pattern, results[i] === "Match");
        }
      });
      pending = skipped;

      if (pending.length > 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  }

  primeTargets(pattern: string, targets: Iterable<string>): void {
    const unique = [...new Set(targets)];
    if (unique.length === 0) {
      return;
    }

    let results: boolean[];
    try {
      results = uri_regex_matches_targets(pattern, unique);
    } catch {
      this.logUnexpectedError();
      results = unique.map(() => false);
    }
    const byTarget = this.primedTargetResults.get(pattern) ?? new Map<string, boolean>();
    unique.forEach((target, i) => byTarget.set(target, results[i]));
    this.primedTargetResults.set(pattern, byTarget);
  }

  matches(pattern: string, target: string): boolean {
    if (target === this.primedTarget) {
      const primed = this.primedResults.get(pattern);
      if (primed !== undefined) {
        return primed;
      }
    }
    const primed = this.primedTargetResults.get(pattern)?.get(target);
    if (primed !== undefined) {
      return primed;
    }

    try {
      return uri_regex_matches(pattern, target);
    } catch {
      this.logUnexpectedError();
      return false;
    }
  }

  tryMatch(pattern: string, target: string): boolean | undefined {
    try {
      // Throws for an oversized target; a one-pattern batch is never skipped.
      const [status] = uri_regex_matches_batch([pattern], target);
      if (status === "Match") {
        return true;
      }
      return this.validate(pattern) === undefined ? false : undefined;
    } catch (e) {
      if (!(isUriMatcherError(e) && e.variant === "TargetTooLong")) {
        this.logUnexpectedError();
      }
      return undefined;
    }
  }

  /** Returns why `pattern` can't be saved, or `undefined` if it can. */
  validate(pattern: string): RegexValidationError | undefined {
    try {
      validate_uri_regex(pattern);
      return undefined;
    } catch (e) {
      if (isUriMatcherError(e)) {
        return e.variant;
      }
      throw e;
    }
  }

  private logUnexpectedError(): void {
    // The error isn't logged in case it carries vault data.
    this.logService?.error("Regular expression evaluation failed; treating it as no match.");
  }
}
