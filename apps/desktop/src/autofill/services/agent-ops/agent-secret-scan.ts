import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { FieldType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

/** Secrets shorter than this are skipped, since a tiny value would match ordinary text. */
const MIN_SECRET_LENGTH = 4;

/**
 * Secrets this long or longer trip on a substring match inside any string value. Shorter ones
 * trip only when a whole string value equals them, so a short custom-field value such as "name"
 * or a PIN such as "2025" does not deny every read of an item that merely contains that text.
 */
const SUBSTRING_MIN_LENGTH = 8;

/** Thrown when a result contains a secret value; the agent only gets a fixed error. */
export class AgentSecretLeakError extends Error {
  constructor() {
    super("an operation result contained a vault secret");
  }
}

/**
 * Every value of a cipher that must never reach an agent, wherever it sits. This lists all
 * secret-bearing slots of every item type, including the ones no projection reads, so a
 * projection that gains a property by mistake is caught here as well.
 *
 * Only Hidden custom fields count. Text and Boolean field values are ordinary data that the user
 * sees in clear, and scanning them would deny a read whenever such a value, such as a hostname or
 * a user name, also appears in the result.
 *
 * Left out on purpose: card expiry month and year, bank branch number and SWIFT code. They are
 * short, low-entropy or public identifiers, and scanning them would deny reads for no leak.
 */
export function cipherSecrets(cipher: CipherView): string[] {
  const values: (string | undefined | null)[] = [
    cipher.notes,
    cipher.login?.password,
    cipher.login?.totp,
    cipher.card?.number,
    cipher.card?.code,
    cipher.identity?.ssn,
    cipher.identity?.passportNumber,
    cipher.identity?.licenseNumber,
    cipher.sshKey?.privateKey,
    cipher.bankAccount?.accountNumber,
    cipher.bankAccount?.routingNumber,
    cipher.bankAccount?.pin,
    cipher.bankAccount?.iban,
    cipher.passport?.passportNumber,
    cipher.passport?.nationalIdentificationNumber,
    cipher.driversLicense?.licenseNumber,
  ];
  for (const credential of cipher.login?.fido2Credentials ?? []) {
    values.push(credential.keyValue);
  }
  for (const field of cipher.fields ?? []) {
    if (field.type === FieldType.Hidden) {
      values.push(field.value);
    }
  }
  for (const entry of cipher.passwordHistory ?? []) {
    values.push(entry.password);
  }
  return values.filter(isScannable);
}

/**
 * The send key and the access link are the bearer secret of a Send, so they are listed with the
 * text. The link is scanned as the path tail "accessId/key", which any base URL ends with.
 */
export function sendSecrets(send: SendView): string[] {
  const key = send.key != null ? send.urlB64Key : undefined;
  const values = [
    send.text?.text,
    send.notes,
    send.password,
    send.accessId,
    key,
    send.accessId && key ? `${send.accessId}/${key}` : undefined,
  ];
  return values.filter(isScannable);
}

/**
 * Throws when a string value of the serialized result holds any of the secrets. JSON keys and
 * structural values such as true or null are not compared, and the result is parsed so escaping
 * does not hide a secret. The check is on exact text, so a transformed secret passes: a name
 * that went through the sanitizer (line breaks to spaces, control characters removed, cut at 100
 * characters) no longer equals the secret. The projections are the primary control and this is
 * the net under them. Pass the secrets of every item the operation looked at, not only the ones
 * it returned, so a bug that returns the wrong item still trips.
 */
export function assertNoSecrets(serialized: string, secrets: Iterable<string>): void {
  const values = stringValues(serialized);
  for (const secret of secrets) {
    if (!isScannable(secret)) {
      continue;
    }
    const substring = secret.length >= SUBSTRING_MIN_LENGTH;
    if (values.some((value) => (substring ? value.includes(secret) : value === secret))) {
      throw new AgentSecretLeakError();
    }
  }
}

function stringValues(serialized: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return [serialized];
  }
  const found: string[] = [];
  const walk = (node: unknown) => {
    if (typeof node === "string") {
      found.push(node);
    } else if (Array.isArray(node)) {
      node.forEach(walk);
    } else if (node != null && typeof node === "object") {
      Object.values(node).forEach(walk);
    }
  };
  walk(parsed);
  return found;
}

function isScannable(value: string | undefined | null): value is string {
  return typeof value === "string" && value.length >= MIN_SECRET_LENGTH;
}
