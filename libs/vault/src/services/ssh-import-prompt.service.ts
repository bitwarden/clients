import { SshKeyData } from "@bitwarden/common/vault/models/data/ssh-key.data";

/**
 * Receives the localized message for an import that failed, so the caller can keep it on screen.
 */
export type SshImportFailureHandler = (message: string) => void;

export abstract class SshImportPromptService {
  abstract importSshKey: (
    text: string,
    onFailure?: SshImportFailureHandler,
  ) => Promise<SshKeyData | null>;
}
