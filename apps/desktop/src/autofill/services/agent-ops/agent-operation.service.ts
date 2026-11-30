import { inject, Injectable } from "@angular/core";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";
import { ToastService } from "@bitwarden/components";
import { LockService } from "@bitwarden/unlock";

import {
  AgentOperationRequestKind,
  AgentOutcome,
  AgentOutcomeStatus,
  AgentRequest,
} from "../../models/agent-request";

import {
  AgentOperation,
  AgentOperationArgumentError,
  AgentOperationCancelledError,
  AgentOperationRefusedError,
  AgentOperationTier,
  AgentOperationTierOffError,
} from "./agent-operation";
import { sessionOperations } from "./session.operations";

/**
 * Runs the operations agents can ask for. Which operations exist is decided here, once; the gate
 * only needs to know whether one has to wait for an unlock.
 */
@Injectable({ providedIn: "root" })
export class AgentOperationService {
  private readonly logService = inject(LogService);

  private readonly operations = new Map<string, AgentOperation>(
    sessionOperations({
      authService: inject(AuthService),
      syncService: inject(SyncService),
      lockService: inject(LockService),
      toastService: inject(ToastService),
      i18nService: inject(I18nService),
      vaultTimeoutSettingsService: inject(VaultTimeoutSettingsService),
    }).map((operation) => [operation.name, operation]),
  );

  /** Unknown operations wait too, so a request is never answered faster than a known one. */
  requiresUnlock(op: string): boolean {
    const operation = this.operations.get(op);
    if (operation == null) {
      return true;
    }
    return operation.requiresUnlock && !(operation.answersWithoutUnlock?.() ?? false);
  }

  /** Undefined for an unknown operation, which fails later with the same error as any other. */
  tierOf(op: string): AgentOperationTier | undefined {
    return this.operations.get(op)?.tier;
  }

  /** The toast copy for waiting on an unlock; undefined when the operation never waits. */
  unlockMessagesOf(op: string): { required: string; timeout: string } | undefined {
    const operation = this.operations.get(op);
    return operation?.requiresUnlock ? operation.unlockMessages : undefined;
  }

  async run(
    request: AgentRequest<AgentOperationRequestKind>,
    userId: UserId | undefined,
    signal: AbortSignal,
    tierOn: () => Promise<boolean>,
    afterReply: (action: () => Promise<void>) => void,
  ): Promise<AgentOutcome> {
    const { op, argsJson } = request.kind;
    const operation = this.operations.get(op);
    if (operation == null) {
      this.logService.warning(`Agent requested an unknown operation: ${op}`);
      return { status: AgentOutcomeStatus.Error };
    }

    let result: unknown;
    try {
      const parsed = operation.validate(parseArguments(argsJson));
      // The router has already answered Timeout once the deadline passes, so a write started now
      // could not be reported to the client.
      if (Date.now() >= request.deadline) {
        this.logService.warning(`Agent operation ${op} missed its deadline`);
        return { status: AgentOutcomeStatus.Error };
      }
      result = await operation.execute(parsed, {
        userId,
        requester: request.requester,
        deadline: request.deadline,
        signal,
        afterReply,
        assertTierOn: async () => {
          if (!(await tierOn())) {
            throw new AgentOperationTierOffError();
          }
        },
      });
    } catch (e: unknown) {
      if (e instanceof AgentOperationTierOffError) {
        return { status: AgentOutcomeStatus.Disabled };
      }
      if (e instanceof AgentOperationArgumentError) {
        this.logService.warning(`Agent operation ${op} rejected its arguments: ${e.message}`);
      } else if (e instanceof AgentOperationRefusedError) {
        this.logService.warning(`Agent operation ${op} was refused: ${e.message}`);
      } else if (e instanceof AgentOperationCancelledError) {
        this.logService.warning(`Agent operation ${op} stopped: ${e.message}`);
      } else {
        this.logService.error(`Agent operation ${op} failed`, e);
      }
      return { status: AgentOutcomeStatus.Error };
    }
    return { status: AgentOutcomeStatus.Approved, resultJson: JSON.stringify(result) };
  }
}

function parseArguments(argsJson: string): Record<string, unknown> {
  let args: unknown;
  try {
    args = JSON.parse(argsJson);
  } catch {
    throw new AgentOperationArgumentError("the arguments are not JSON");
  }
  if (args == null || typeof args !== "object" || Array.isArray(args)) {
    throw new AgentOperationArgumentError("the arguments are not an object");
  }
  return args as Record<string, unknown>;
}
