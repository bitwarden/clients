import { AccessPolicyService, ProjectService, SecretService } from "@bitwarden/bit-sm";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService } from "@bitwarden/legacy-crypto";
import { SafeProvider, safeProvider } from "@bitwarden/ui-common";

import { ProjectListService } from "./project-list.service";
import { SecretDetailService } from "./secret-detail.service";
import { SecretListService } from "./secret-list.service";

/**
 * Route-level providers for the read-only desktop Secrets Manager view. Only the services the
 * view uses are registered; the shared `@bitwarden/bit-sm` services perform all API calls and
 * decryption.
 */
export function provideSecretsManager(): SafeProvider[] {
  return [
    safeProvider({
      provide: AccessPolicyService,
      deps: [KeyService, ApiService, EncryptService, AccountService, LogService],
    }),
    safeProvider({
      provide: SecretService,
      deps: [KeyService, ApiService, EncryptService, AccessPolicyService, AccountService],
    }),
    safeProvider({
      provide: ProjectService,
      deps: [KeyService, ApiService, EncryptService, AccountService],
    }),
    safeProvider(SecretListService),
    safeProvider(ProjectListService),
    safeProvider(SecretDetailService),
  ];
}
