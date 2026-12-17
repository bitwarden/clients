import { ErrorResponse } from "@bitwarden/common/models/response/error.response";

import { isNoAccessError } from "./oidc.component";

describe("isNoAccessError", () => {
  const err = (status: number) => new ErrorResponse({}, status);

  it("treats 404 and 403 as no access", () => {
    expect(isNoAccessError(err(404))).toBe(true);
    expect(isNoAccessError(err(403))).toBe(true);
  });

  it("does not swallow other errors", () => {
    expect(isNoAccessError(err(500))).toBe(false);
    expect(isNoAccessError(new Error("boom"))).toBe(false);
  });
});
