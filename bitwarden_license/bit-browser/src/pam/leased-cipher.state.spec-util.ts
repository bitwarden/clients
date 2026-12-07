import { StateProvider } from "@bitwarden/common/platform/state";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";

import { LEASED_CIPHERS, LeasedCipherEntry } from "./leased-cipher.state";

export const NOW = new Date("2026-10-15T12:00:00.000Z").getTime();

/** ISO timestamp `offsetMs` from {@link NOW}. */
export const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

export const IN_AN_HOUR = at(60 * 60 * 1000);

/** A live lease whose cipher the user has used, so its copy is held. */
export const leaseEntry = (
  cipherId: string,
  notAfter = IN_AN_HOUR,
): LeasedCipherEntry & { cipher: CipherData } => ({
  leaseId: `lease-${cipherId}`,
  notAfter,
  cipher: Object.assign(new CipherData(), { id: cipherId }),
});

/** A live lease whose cipher the user has not used yet on this device, so no copy is held. */
export const unusedLeaseEntry = (cipherId: string, notAfter = IN_AN_HOUR): LeasedCipherEntry => ({
  leaseId: `lease-${cipherId}`,
  notAfter,
});

/** The cipher id an entry from {@link leaseEntry} or {@link unusedLeaseEntry} was built for. */
const cipherIdOf = (entry: LeasedCipherEntry) => entry.leaseId.slice("lease-".length);

export const seedLeases = (
  stateProvider: StateProvider,
  userId: UserId,
  entries: LeasedCipherEntry[],
  refreshedAt = NOW,
) =>
  stateProvider.setUserState(
    LEASED_CIPHERS,
    { refreshedAt, leases: Object.fromEntries(entries.map((e) => [cipherIdOf(e), e])) },
    userId,
  );
