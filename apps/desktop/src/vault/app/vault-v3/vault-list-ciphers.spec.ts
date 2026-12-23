import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { vaultListCiphers$ } from "./vault-list-ciphers";

describe("vaultListCiphers$", () => {
  const userId = "user-1" as UserId;
  const withRestricted = [
    { id: "unrestricted" },
    { id: "restricted", partial: true },
  ] as CipherView[];

  let cipherService: MockProxy<CipherService>;

  beforeEach(() => {
    cipherService = mock<CipherService>();
    cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(of(withRestricted));
  });

  it("lists restricted ciphers", async () => {
    const ciphers = await firstValueFrom(vaultListCiphers$(cipherService, userId));

    expect(ciphers).toBe(withRestricted);
    expect(cipherService.cipherListViewsIncludingRestricted$).toHaveBeenCalledWith(userId);
  });
});
