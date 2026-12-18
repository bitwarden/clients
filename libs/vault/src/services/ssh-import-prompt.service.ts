import { SshKeyData } from "@bitwarden/common/vault/models/data/ssh-key.data";

/**
 * Receives the localized message for an import that failed, so the caller can keep it on screen.
 * The reason is "wrongPassword" when the key's password was entered incorrectly.
 */
export type SshImportFailureHandler = (message: string, reason?: "wrongPassword") => void;

export abstract class SshImportPromptService {
  abstract importSshKeyFromClipboard: (
    onFailure?: SshImportFailureHandler,
  ) => Promise<SshKeyData | null>;
  abstract importSshKey: (
    text: string,
    onFailure?: SshImportFailureHandler,
  ) => Promise<SshKeyData | null>;
}
