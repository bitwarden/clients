/**
 * Splits text into lowercase words. Punctuation, camel case and the step from letters to digits
 * separate words. Accents are dropped, so "ändern" and "andern" are the same.
 */
export function toWords(text: string): string[] {
  const spaced = text
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .replace(/(\p{L})(\d)/gu, "$1 $2")
    .replace(/(\d)(\p{L})/gu, "$1 $2");
  return (
    spaced
      .toLowerCase()
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/ß/g, "ss")
      .match(/[\p{L}\d]+/gu) ?? []
  );
}
