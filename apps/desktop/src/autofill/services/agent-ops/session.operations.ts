import { firstValueFrom } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { SyncService } from "@bitwarden/common/platform/sync";

import { AgentOperation, AgentOperationArgumentError } from "./agent-operation";

export type SessionOperationDeps = {
  authService: AuthService;
  syncService: SyncService;
};

export function sessionOperations({
  authService,
  syncService,
}: SessionOperationDeps): AgentOperation[] {
  const status: AgentOperation<void> = {
    name: "status",
    tier: "session",
    requiresUnlock: false,
    validate: (args) => {
      if (Object.keys(args).length > 0) {
        throw new AgentOperationArgumentError("status takes no arguments");
      }
    },
    execute: async (_, { userId }) => {
      const state = await firstValueFrom(authService.activeAccountStatus$);
      const lastSync = userId == null ? null : await firstValueFrom(syncService.lastSync$(userId));
      return {
        locked: state !== AuthenticationStatus.Unlocked,
        lastSync: lastSync?.toISOString() ?? null,
      };
    },
  };

  return [status as AgentOperation];
}
