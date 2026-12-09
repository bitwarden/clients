// Without `esModuleInterop`, a default import of JSON doesn't resolve to the whole document.
import * as messages from "@bitwarden/web-vault/locales/en/messages.json";

/** The English copy for `key`, for specs that check what a hint tells the admin. */
export function enMessage(key: string): string {
  const entry = (messages as Record<string, { message: string } | undefined>)[key];
  if (entry == null) {
    throw new Error(`Missing English message: ${key}`);
  }
  return entry.message;
}
