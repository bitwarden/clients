const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

// Only offer the conversion for an unpadded raw key from the extension.
// An underscore in an otpauth URI label or parameter is unrelated.
export function isLegacyAuthenticatorKey(key: string | null | undefined): boolean {
  const compact = key?.replace(/\s/g, "") ?? "";
  return compact.includes("_") && /[a-z2-7]/i.test(compact) && /^[a-z2-7_]+$/i.test(compact);
}

/**
 * Encode the HMAC key bytes used by Authenticator Extension 8.0.1 as ordinary Base32.
 * Its Base32-to-hex decoder treats an unknown character's index (-1) as "000-1".
 * The affected nibble becomes the literal "NaN" in the hex passed to CryptoJS.
 * https://github.com/Authenticator-Extension/Authenticator/blob/v8.0.1/src/models/key-utilities.ts
 */
export function convertLegacyAuthenticatorKey(key: string): string {
  const bits = Array.from(key.replace(/\s/g, "").toUpperCase(), (symbol) =>
    alphabet.indexOf(symbol).toString(2).padStart(5, "0"),
  ).join("");

  let hex = "";
  for (let i = 0; i + 4 <= bits.length; i += 4) {
    hex += Number("0b" + bits.slice(i, i + 4)).toString(16);
  }
  if (hex.length % 2 === 1) {
    hex = hex.endsWith("0") ? hex.slice(0, -1) : hex + "0";
  }

  // CryptoJS parses two characters at a time. A partial hex pair is accepted
  // and a pair that starts with a non-hex character contributes a zero byte.
  let byteBits = "";
  for (let i = 0; i < hex.length; i += 2) {
    const byte = Number.parseInt(hex.slice(i, i + 2), 16) || 0;
    byteBits += byte.toString(2).padStart(8, "0");
  }
  let base32 = "";
  for (let i = 0; i < byteBits.length; i += 5) {
    base32 += alphabet[Number.parseInt(byteBits.slice(i, i + 5).padEnd(5, "0"), 2)];
  }
  return base32;
}
