import { SshKeyData } from "@bitwarden/common/vault/models/data/ssh-key.data";

/**
 * Receives the localized message for an import that failed, so the caller can keep it on screen.
 */
export type SshImportFailureHandler = (message: string) => void;

export abstract class SshImportPromptService {
  /** Reads the clipboard and imports it. Used while the SSH key generator flag is off. */
  abstract importSshKeyFromClipboard: () => Promise<SshKeyData | null>;

  abstract importSshKey: (
    text: string,
    onFailure?: SshImportFailureHandler,
  ) => Promise<SshKeyData | null>;
}
