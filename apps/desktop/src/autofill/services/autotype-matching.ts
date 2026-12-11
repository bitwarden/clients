import {
  AutotypePairingData,
  isAutotypePairingPackagingType,
} from "@bitwarden/common/desktop-native/models/autotype-pairing-data";
import {
  DesktopAutotypePairingUri,
  isDesktopAppUri,
} from "@bitwarden/common/desktop-native/models/desktop-autotype-pairing-uri";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

/** The focused app, as the main process describes it */
export type FocusedApp = {
  name: string;
  path: string;
};

/**
 * Whether a pairing's app is the focused app.
 *
 * - The name must match exactly.
 * - The path is compared ignoring case, because Windows paths are case-insensitive: two paths that
 *   differ only in case name the same executable.
 *
 * Both paths were normalized by the same Rust path normalizer (e.g. `%LOCALAPPDATA%\...`), so
 * they're compared whole, with no trimming or further normalization.
 */
export function isPairedApp(
  pairedApp: AutotypePairingData["appData"],
  focusedApp: FocusedApp,
): boolean {
  return (
    pairedApp.name === focusedApp.name &&
    equalIgnoringCase(pairedApp.normalizedPath, focusedApp.path)
  );
}

// Compares two strings ignoring case, the same way in every locale. `localeCompare` isn't used,
// because its result depends on the user's locale. Characters are compared one at a time, like
// Windows does, so a case mapping that changes the length (`ß` → `SS`) never makes two paths
// Windows treats as different equal.
function equalIgnoringCase(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }

  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i] && a[i].toUpperCase() !== b[i].toUpperCase()) {
      return false;
    }
  }
  return true;
}

/** Counts that describe how a login was found, for the dev logs. Never names or IDs. */
export type AutotypeMatchCounts = {
  /** Items in the vault */
  items: number;
  /** Logins that can be typed */
  eligible: number;
  /** Items left out before looking at their pairings, by reason */
  skipped: {
    notALogin: number;
    deletedOrArchived: number;
    reprompt: number;
    hiddenPassword: number;
    incomplete: number;
  };
  /** Pairings with the focused app, on eligible logins */
  pairings: number;
  /** Eligible logins with at least one pairing with the focused app */
  matchingLogins: number;
  /** Desktop app URIs on eligible logins that aren't a pairing this client can read */
  invalidPairings: number;
  /** Pairings on eligible logins made by a client packaging this client doesn't know */
  unknownPackaging: number;
  /** Whether more than one login had the oldest pairing, so the older login won */
  tieBroken: boolean;
};

export type AutotypeMatch = {
  /** The login to type, or `undefined` when no eligible login is paired with the focused app */
  login: CipherView | undefined;
  counts: AutotypeMatchCounts;
};

/**
 * Finds the login to type into the focused app: of the eligible logins paired with it, the one
 * with the oldest pairing.
 *
 * - A login is eligible when it's a login that isn't deleted or archived, doesn't ask for the
 *   master password again, has a password the user can view, and has both a username and a
 *   password. Other items are left out first, so the oldest eligible pairing wins.
 * - Pairings that aren't valid, or that were made by a client packaging this client doesn't
 *   know, are left out.
 * - A login's own oldest matching pairing is what counts. If two logins have the same oldest
 *   pairing (a cloned login copies its pairing), the login created first wins, then the lower
 *   cipher ID, so the same login is always picked.
 */
export function findAutotypeLogin(ciphers: CipherView[], focusedApp: FocusedApp): AutotypeMatch {
  const counts: AutotypeMatchCounts = {
    items: ciphers.length,
    eligible: 0,
    skipped: { notALogin: 0, deletedOrArchived: 0, reprompt: 0, hiddenPassword: 0, incomplete: 0 },
    pairings: 0,
    matchingLogins: 0,
    invalidPairings: 0,
    unknownPackaging: 0,
    tieBroken: false,
  };

  const matches: { login: CipherView; oldestPairing: number }[] = [];

  for (const cipher of ciphers) {
    const skipReason = whySkipped(cipher);
    if (skipReason != null) {
      counts.skipped[skipReason]++;
      continue;
    }
    counts.eligible++;

    let oldestPairing: number | undefined;
    for (const { uri } of cipher.login.uris ?? []) {
      if (uri == null || !isDesktopAppUri(uri)) {
        continue;
      }

      const pairing = DesktopAutotypePairingUri.fromString(uri);
      if (pairing == null) {
        counts.invalidPairings++;
        continue;
      }
      if (!isAutotypePairingPackagingType(pairing.data.clientData.packagingType)) {
        counts.unknownPackaging++;
        continue;
      }
      if (!isPairedApp(pairing.data.appData, focusedApp)) {
        continue;
      }

      counts.pairings++;
      const { pairingTimestamp } = pairing.data.metadata;
      oldestPairing =
        oldestPairing == null ? pairingTimestamp : Math.min(oldestPairing, pairingTimestamp);
    }

    if (oldestPairing != null) {
      matches.push({ login: cipher, oldestPairing });
    }
  }

  counts.matchingLogins = matches.length;
  if (matches.length === 0) {
    return { login: undefined, counts };
  }

  matches.sort(
    (a, b) =>
      a.oldestPairing - b.oldestPairing ||
      creationTime(a.login) - creationTime(b.login) ||
      compareIds(a.login.id, b.login.id),
  );
  counts.tieBroken = matches.length > 1 && matches[1].oldestPairing === matches[0].oldestPairing;

  return { login: matches[0].login, counts };
}

// Why an item can't be typed, or `null` when it's an eligible login
function whySkipped(cipher: CipherView): keyof AutotypeMatchCounts["skipped"] | null {
  // Every `CipherView` has a `login`, even cards and notes, so the type must be checked
  if (cipher.type !== CipherType.Login) {
    return "notALogin";
  }
  if (cipher.isDeleted || cipher.isArchived) {
    return "deletedOrArchived";
  }
  if (cipher.reprompt !== CipherRepromptType.None) {
    return "reprompt";
  }
  if (!cipher.viewPassword) {
    return "hiddenPassword";
  }
  if (!cipher.login.username || !cipher.login.password) {
    return "incomplete";
  }
  return null;
}

// A login without a creation date sorts after the ones that have one
function creationTime(login: CipherView): number {
  return login.creationDate?.getTime() ?? Number.POSITIVE_INFINITY;
}

// Ordinal comparison, so the order doesn't depend on the user's locale
function compareIds(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}
