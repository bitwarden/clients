import { inject, Injectable } from "@angular/core";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";

import {
  AgentOperationRequestKind,
  AgentOutcome,
  AgentOutcomeStatus,
  AgentRequest,
} from "../../models/agent-request";

import { AgentOperation, AgentOperationArgumentError } from "./agent-operation";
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
    }).map((operation) => [operation.name, operation]),
  );

  /** Unknown operations wait too, so a request is never answered faster than a known one. */
  requiresUnlock(op: string): boolean {
    return this.operations.get(op)?.requiresUnlock ?? true;
  }

  async run(
    request: AgentRequest<AgentOperationRequestKind>,
    userId: UserId | undefined,
    signal: AbortSignal,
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
      });
    } catch (e: unknown) {
      if (e instanceof AgentOperationArgumentError) {
        this.logService.warning(`Agent operation ${op} rejected its arguments: ${e.message}`);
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
