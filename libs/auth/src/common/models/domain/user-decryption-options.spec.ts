import { IdentityTokenResponse } from "@bitwarden/common/auth/models/response/identity-token.response";
import { IncompleteServerResponseError } from "@bitwarden/common/platform/errors";

import { UserDecryptionOptions } from "./user-decryption-options";

describe("UserDecryptionOptions.fromIdentityTokenResponse", () => {
  it.each([
    { description: "the response is nullish", response: null, message: /Response is nullish/ },
    {
      description: "the response has no userDecryptionOptions",
      response: {} as IdentityTokenResponse,
      message: /userDecryptionOptions is missing in response/,
    },
  ])("throws an IncompleteServerResponseError when $description", ({ response, message }) => {
    const act = () => UserDecryptionOptions.fromIdentityTokenResponse(response);

    expect(act).toThrow(IncompleteServerResponseError);
    expect(act).toThrow(message);
  });
});
