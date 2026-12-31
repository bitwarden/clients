import { Observable } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CipherListView } from "@bitwarden/sdk-internal";

/**
 * The ciphers the vault page lists. Restricted ciphers are included, since the table gates them.
 */
export function vaultListCiphers$(
  cipherService: CipherService,
  userId: UserId,
): Observable<CipherListView[] | CipherView[]> {
  return cipherService.cipherListViewsIncludingRestricted$(userId);
}
