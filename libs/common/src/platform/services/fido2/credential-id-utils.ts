// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Fido2Utils } from "./fido2-utils";
import { guidToRawFormat } from "./guid-utils";

export function parseCredentialId(encodedCredentialId: string): Uint8Array<ArrayBuffer> {
  try {
    if (encodedCredentialId.startsWith("b64.")) {
      const buffer = Fido2Utils.stringToArray(encodedCredentialId.slice(4));
      return buffer.byteLength === 0 ? undefined : buffer;
    }

    return guidToRawFormat(encodedCredentialId);
  } catch {
    return undefined;
  }
}

/**
 * Compares two credential IDs for equality.
 */
export function compareCredentialIds(
  a: Uint8Array<ArrayBuffer>,
  b: Uint8Array<ArrayBuffer>,
): boolean {
  if (a == null || b == null || a.byteLength !== b.byteLength) {
    return false;
  }

  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }

  return true;
}
