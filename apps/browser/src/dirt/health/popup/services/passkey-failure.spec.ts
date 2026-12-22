import { classifyPasskeyFailure, passkeyFailureCopy } from "./passkey-failure";

describe("classifyPasskeyFailure", () => {
  it("is offline whenever the browser is offline", () => {
    expect(classifyPasskeyFailure(new Error("x"), false)).toBe("offline");
    expect(classifyPasskeyFailure(undefined, false)).toBe("offline");
  });

  it.each([
    ["a timeout", Object.assign(new Error("t"), { name: "TimeoutError" })],
    ["an abort", Object.assign(new Error("t"), { name: "AbortError" })],
    ["a 503", { statusCode: 503 }],
    ["a 404", { status: 404 }],
    ["a network error while online", new TypeError("Failed to fetch")],
  ])("is directory for %s", (_, error) => {
    expect(classifyPasskeyFailure(error, true)).toBe("directory");
  });

  it.each([[undefined], [new Error("boom")], [{ statusCode: 400 }], ["text"]])(
    "is unknown for %p",
    (error) => {
      expect(classifyPasskeyFailure(error, true)).toBe("unknown");
    },
  );
});

describe("passkeyFailureCopy", () => {
  it.each([
    ["offline", "passkeyOpportunitiesFailedOfflineDesc"],
    ["directory", "passkeyOpportunitiesFailedDirectoryDesc"],
    ["unknown", "passkeyOpportunitiesFailedDesc"],
  ] as const)("maps %s", (kind, descriptionKey) => {
    expect(passkeyFailureCopy({ kind, retried: false })).toEqual({
      titleKey: "passkeyOpportunitiesFailed",
      descriptionKey,
    });
  });

  it("uses the still-failed copy after a failed retry, whatever the cause", () => {
    expect(passkeyFailureCopy({ kind: "offline", retried: true })).toEqual({
      titleKey: "passkeyOpportunitiesStillFailed",
      descriptionKey: "passkeyOpportunitiesStillFailedDesc",
    });
  });

  it("defaults to the unknown copy", () => {
    expect(passkeyFailureCopy(null).descriptionKey).toBe("passkeyOpportunitiesFailedDesc");
  });
});
