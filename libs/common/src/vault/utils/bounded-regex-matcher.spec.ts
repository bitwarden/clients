import { mock } from "jest-mock-extended";

import {
  uri_regex_matches,
  uri_regex_matches_batch,
  uri_regex_matches_targets,
  validate_uri_regex,
} from "@bitwarden/sdk-internal";

import { LogService } from "../../platform/abstractions/log.service";
import { SdkLoadService } from "../../platform/abstractions/sdk/sdk-load.service";

import { NO_REGEX_MATCHES, SdkBoundedRegexMatcher } from "./bounded-regex-matcher";

jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  isUriMatcherError: (error: unknown) => (error as Error)?.name === "UriMatcherError",
  uri_regex_matches: jest.fn(),
  uri_regex_matches_batch: jest.fn(),
  uri_regex_matches_targets: jest.fn(),
  validate_uri_regex: jest.fn(),
}));

const uriMatcherError = (variant: string) =>
  Object.assign(new Error("Pattern is not usable"), { name: "UriMatcherError", variant });

describe("SdkBoundedRegexMatcher", () => {
  const matches = uri_regex_matches as jest.MockedFunction<typeof uri_regex_matches>;
  const matchesBatch = uri_regex_matches_batch as jest.MockedFunction<
    typeof uri_regex_matches_batch
  >;
  const matchesTargets = uri_regex_matches_targets as jest.MockedFunction<
    typeof uri_regex_matches_targets
  >;
  const validate = validate_uri_regex as jest.MockedFunction<typeof validate_uri_regex>;
  const logService = mock<LogService>();
  let matcher: SdkBoundedRegexMatcher;

  beforeEach(() => {
    jest.resetAllMocks();
    matcher = new SdkBoundedRegexMatcher(logService);
  });

  const expectFailureLogged = () =>
    expect(logService.error).toHaveBeenCalledWith(
      "Regular expression evaluation failed; treating it as no match.",
    );

  describe("create", () => {
    it("resolves once the SDK has loaded", async () => {
      jest.replaceProperty(SdkLoadService, "Ready", Promise.resolve());
      matches.mockReturnValue(true);

      const created = await SdkBoundedRegexMatcher.create(logService);

      expect(created.matches("^a", "abc")).toBe(true);
    });

    it("waits while the SDK is loading", async () => {
      jest.replaceProperty(SdkLoadService, "Ready", new Promise<void>(() => {}));
      const onCreated = jest.fn();

      void SdkBoundedRegexMatcher.create(logService).then(onCreated);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(onCreated).not.toHaveBeenCalled();
    });
  });

  describe("prime", () => {
    it("evaluates unique patterns in one call and answers later matches from the results", async () => {
      matchesBatch.mockReturnValue(["Match", "NoMatch"]);

      await matcher.prime(["^a", "^b", "^a"], "abc");

      expect(matchesBatch).toHaveBeenCalledTimes(1);
      expect(matchesBatch).toHaveBeenCalledWith(["^a", "^b"], "abc");
      expect(matcher.matches("^a", "abc")).toBe(true);
      expect(matcher.matches("^b", "abc")).toBe(false);
      expect(matches).not.toHaveBeenCalled();
    });

    it("does not call the SDK when there are no patterns", async () => {
      await matcher.prime([], "abc");

      expect(matchesBatch).not.toHaveBeenCalled();
    });

    it("retries patterns the SDK skipped until all are evaluated", async () => {
      matchesBatch
        .mockReturnValueOnce(["NoMatch", "Skipped", "Skipped"])
        .mockReturnValueOnce(["Match", "Skipped"])
        .mockReturnValueOnce(["NoMatch"]);

      await matcher.prime(["^a", "^b", "^c"], "abc");

      expect(matchesBatch.mock.calls).toEqual([
        [["^a", "^b", "^c"], "abc"],
        [["^b", "^c"], "abc"],
        [["^c"], "abc"],
      ]);
      expect(matcher.matches("^a", "abc")).toBe(false);
      expect(matcher.matches("^b", "abc")).toBe(true);
      expect(matcher.matches("^c", "abc")).toBe(false);
      expect(matches).not.toHaveBeenCalled();
    });

    it("matches no pattern against an oversized target", async () => {
      matchesBatch.mockImplementation(() => {
        throw uriMatcherError("TargetTooLong");
      });

      await matcher.prime(["^a", "^b"], "abc");

      expect(matcher.matches("^a", "abc")).toBe(false);
      expect(matcher.matches("^b", "abc")).toBe(false);
      expect(matches).not.toHaveBeenCalled();
    });

    it("matches no remaining pattern after an unexpected error", async () => {
      matchesBatch.mockReturnValueOnce(["Match", "Skipped"]).mockImplementationOnce(() => {
        throw new Error("unexpected");
      });

      await matcher.prime(["^a", "^b"], "abc");

      expect(matcher.matches("^a", "abc")).toBe(true);
      expect(matcher.matches("^b", "abc")).toBe(false);
      expect(matches).not.toHaveBeenCalled();
      expectFailureLogged();
    });

    it("falls back to single evaluation for other patterns or targets", async () => {
      matchesBatch.mockReturnValue(["Match"]);
      matches.mockReturnValue(false);
      await matcher.prime(["^a"], "abc");

      expect(matcher.matches("^a", "xyz")).toBe(false);
      expect(matcher.matches("^c", "abc")).toBe(false);
      expect(matches).toHaveBeenCalledWith("^a", "xyz");
      expect(matches).toHaveBeenCalledWith("^c", "abc");
    });

    it("discards results from a previous target", async () => {
      matchesBatch.mockReturnValueOnce(["Match"]).mockReturnValueOnce(["NoMatch"]);

      await matcher.prime(["^a"], "abc");
      await matcher.prime(["^a"], "abd");

      expect(matcher.matches("^a", "abd")).toBe(false);
    });
  });

  describe("primeTargets", () => {
    it("evaluates unique targets in one call and answers later matches from the results", () => {
      matchesTargets.mockReturnValue([true, false]);

      matcher.primeTargets("^user", ["username", "password", "username"]);

      expect(matchesTargets).toHaveBeenCalledTimes(1);
      expect(matchesTargets).toHaveBeenCalledWith("^user", ["username", "password"]);
      expect(matcher.matches("^user", "username")).toBe(true);
      expect(matcher.matches("^user", "password")).toBe(false);
      expect(matches).not.toHaveBeenCalled();
    });

    it("does not call the SDK when there are no targets", () => {
      matcher.primeTargets("^user", []);

      expect(matchesTargets).not.toHaveBeenCalled();
    });

    it("keeps results for each pattern", () => {
      matchesTargets.mockReturnValueOnce([true]).mockReturnValueOnce([false]);

      matcher.primeTargets("^user", ["username"]);
      matcher.primeTargets("^pass", ["username"]);

      expect(matcher.matches("^user", "username")).toBe(true);
      expect(matcher.matches("^pass", "username")).toBe(false);
      expect(matches).not.toHaveBeenCalled();
    });

    it("matches no target after an unexpected error", () => {
      matchesTargets.mockImplementation(() => {
        throw new Error("unexpected");
      });

      matcher.primeTargets("^user", ["username"]);

      expect(matcher.matches("^user", "username")).toBe(false);
      expect(matches).not.toHaveBeenCalled();
      expectFailureLogged();
    });
  });

  describe("matches", () => {
    it("does not match after an unexpected error", () => {
      matches.mockImplementation(() => {
        throw new Error("unexpected");
      });

      expect(matcher.matches("^a", "abc")).toBe(false);
      expectFailureLogged();
    });
  });

  describe("tryMatch", () => {
    it("returns whether a usable pattern matches", () => {
      matchesBatch.mockReturnValueOnce(["Match"]).mockReturnValueOnce(["NoMatch"]);

      expect(matcher.tryMatch("^a", "abc")).toBe(true);
      expect(matcher.tryMatch("^b", "abc")).toBe(false);
    });

    it("returns undefined for a pattern the SDK rejects", () => {
      matchesBatch.mockReturnValue(["NoMatch"]);
      validate.mockImplementation(() => {
        throw uriMatcherError("UnsupportedBackreference");
      });

      expect(matcher.tryMatch("(a)\\1", "abc")).toBeUndefined();
    });

    it("returns undefined for an oversized target without logging", () => {
      matchesBatch.mockImplementation(() => {
        throw uriMatcherError("TargetTooLong");
      });

      expect(matcher.tryMatch("^a", "abc")).toBeUndefined();
      expect(logService.error).not.toHaveBeenCalled();
    });

    it("returns undefined after an unexpected error", () => {
      matchesBatch.mockImplementation(() => {
        throw new Error("unexpected");
      });

      expect(matcher.tryMatch("^a", "abc")).toBeUndefined();
      expectFailureLogged();
    });
  });

  describe("validate", () => {
    it("returns undefined for a usable pattern", () => {
      expect(matcher.validate("^https://example\\.com/")).toBeUndefined();
    });

    it("returns the reason a pattern can't be saved", () => {
      validate.mockImplementation(() => {
        throw uriMatcherError("UnsupportedLookaround");
      });

      expect(matcher.validate("x(?!.*logout)")).toBe("UnsupportedLookaround");
    });

    it("rethrows unexpected errors", () => {
      validate.mockImplementation(() => {
        throw new Error("unexpected");
      });

      expect(() => matcher.validate("^a")).toThrow("unexpected");
    });
  });
});

describe("NO_REGEX_MATCHES", () => {
  it("never matches", () => {
    expect(NO_REGEX_MATCHES.matches(".*", "anything")).toBe(false);
  });

  it("can't evaluate any pattern", () => {
    expect(NO_REGEX_MATCHES.tryMatch(".*", "anything")).toBeUndefined();
  });
});
