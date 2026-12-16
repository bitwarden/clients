import { inject, Injectable } from "@angular/core";
import { firstValueFrom, map, of, take, timeout } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AuditService } from "@bitwarden/common/abstractions/audit.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { SendDecryptionService } from "@bitwarden/common/tools/send/services/send-decryption.service";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderApiServiceAbstraction } from "@bitwarden/common/vault/abstractions/folder/folder-api.service.abstraction";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { DialogService, ToastService } from "@bitwarden/components";
import { PasswordGenerationServiceAbstraction } from "@bitwarden/generator-legacy";
import { KeyService } from "@bitwarden/key-management";
import { SendPolicyService } from "@bitwarden/send-ui";
import { LockService } from "@bitwarden/unlock";
import { PasswordRepromptService } from "@bitwarden/vault";

import { FingerprintPhraseService } from "../../../app/accounts/settings-account/security-and-danger";
import { DesktopSettingsService } from "../../../platform/services/desktop-settings.service";
import { ApproveAgentOperationComponent } from "../../components/approve-agent-operation.component";
import {
  AgentSendLinkComponent,
  AgentSendLinkParams,
} from "../../components/approve-agent-send-link.component";
import { AgentAccessPromptType, AgentCapabilityTier } from "../../models/agent-access-setting";
import {
  AgentOperationRequestKind,
  AgentOutcome,
  AgentOutcomeStatus,
  AgentRequest,
  AgentRequester,
  verifiedSigner,
} from "../../models/agent-request";
import { AgentRequestGate } from "../agent-request-gate.service";

import {
  AgentOperation,
  AgentOperationApproval,
  AgentOperationArgumentError,
  AgentOperationCancelledError,
  AgentOperationDeniedError,
  AgentOperationExpiredError,
  AgentOperationNotFoundError,
  AgentOperationRefusedError,
  AgentOperationTier,
  AgentOperationTierOffError,
  MIN_TIME_TO_WRITE_MS,
} from "./agent-operation";
import { folderWriteOperations } from "./folder.operations";
import { itemWriteOperations } from "./item.operations";
import { sendOperations } from "./send.operations";
import { sessionOperations } from "./session.operations";
import { vaultReadOperations } from "./vault-read.operations";

/**
 * Runs the operations agents can ask for. Which operations exist is decided here, once; the gate
 * only needs to know whether one has to wait for an unlock.
 */
@Injectable({ providedIn: "root" })
export class AgentOperationService {
  private readonly logService = inject(LogService);
  private readonly gate = inject(AgentRequestGate);
  private readonly dialogService = inject(DialogService);
  private readonly i18nService = inject(I18nService);
  private readonly passwordRepromptService = inject(PasswordRepromptService);
  private readonly settings = inject(DesktopSettingsService);
  private readonly toastService = inject(ToastService);

  private readonly operations = new Map<string, AgentOperation>(
    [
      ...sessionOperations({
        authService: inject(AuthService),
        syncService: inject(SyncService),
        lockService: inject(LockService),
        toastService: this.toastService,
        i18nService: this.i18nService,
        vaultTimeoutSettingsService: inject(VaultTimeoutSettingsService),
      }),
      ...folderWriteOperations({
        folderService: inject(FolderService),
        folderApiService: inject(FolderApiServiceAbstraction),
        keyService: inject(KeyService),
        i18nService: this.i18nService,
      }),
      ...itemWriteOperations({
        cipherService: inject(CipherService),
        cipherAuthorizationService: inject(CipherAuthorizationService),
        folderService: inject(FolderService),
        folderApiService: inject(FolderApiServiceAbstraction),
        collectionService: inject(CollectionService),
        organizationService: inject(OrganizationService),
        apiService: inject(ApiService),
        restrictedItemTypesService: inject(RestrictedItemTypesService),
        policyService: inject(PolicyService),
        passwordGenerationService: inject(PasswordGenerationServiceAbstraction),
        i18nService: this.i18nService,
      }),
      ...sendOperations({
        sendService: inject(SendService),
        sendApiService: inject(SendApiService),
        sendDecryptionService: inject(SendDecryptionService),
        sendPolicyService: inject(SendPolicyService),
        environmentService: inject(EnvironmentService),
        showSendLink: (params) => this.showSendLink(params),
        i18nService: this.i18nService,
      }),
      ...vaultReadOperations({
        cipherService: inject(CipherService),
        folderService: inject(FolderService),
        collectionService: inject(CollectionService),
        organizationService: inject(OrganizationService),
        auditService: inject(AuditService),
        fingerprintPhraseService: inject(FingerprintPhraseService),
        i18nService: this.i18nService,
      }),
    ].map((operation) => [operation.name, operation]),
  );

  private async showSendLink(params: AgentSendLinkParams): Promise<void> {
    ipc.platform.focusWindow();
    await firstValueFrom(AgentSendLinkComponent.open(this.dialogService, params).closed, {
      defaultValue: undefined,
    });
  }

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
        assertTimeToWrite: () => {
          if (request.deadline - Date.now() < MIN_TIME_TO_WRITE_MS) {
            throw new AgentOperationExpiredError("too little time is left to start a write");
          }
        },
        approve: (approval) => this.approve(operation, request, signal, approval),
      });
    } catch (e: unknown) {
      if (e instanceof AgentOperationTierOffError) {
        return { status: AgentOutcomeStatus.Disabled };
      }
      if (e instanceof AgentOperationDeniedError) {
        return { status: AgentOutcomeStatus.Denied };
      }
      if (e instanceof AgentOperationExpiredError) {
        return { status: AgentOutcomeStatus.Timeout };
      }
      if (e instanceof AgentOperationNotFoundError) {
        return { status: AgentOutcomeStatus.NotFound };
      }
      if (e instanceof AgentOperationArgumentError) {
        this.logService.warning(`Agent operation ${op} rejected its arguments`);
      } else if (e instanceof AgentOperationRefusedError) {
        this.logService.warning(`Agent operation ${op} was refused`);
      } else if (e instanceof AgentOperationCancelledError) {
        this.logService.warning(`Agent operation ${op} stopped`);
      } else {
        this.logService.error(`Agent operation ${op} failed`, e);
      }
      return { status: AgentOutcomeStatus.Error };
    }
    return { status: AgentOutcomeStatus.Approved, resultJson: JSON.stringify(result) };
  }

  /**
   * Shows the operation dialog and resolves only on an approval. While the Read switch is on, a
   * read needs no dialog, though an item that asks for the master password still does. A read the
   * user asked to remember is answered without a dialog for the time the user chose or until the vault locks, but only for a
   * verified Developer ID signer and the same request, and never when a master password prompt
   * follows. Nothing else is remembered, so a change always asks.
   */
  private async approve(
    operation: AgentOperation,
    { requester, deadline }: AgentRequest<AgentOperationRequestKind>,
    signal: AbortSignal,
    { summary, rememberScope, reprompt }: AgentOperationApproval,
  ): Promise<void> {
    if (operation.tier === AgentCapabilityTier.Read && (await this.readsAreAllowed(deadline))) {
      await this.afterApproval(reprompt, deadline, signal);
      return;
    }
    const key = await this.rememberKey(operation, requester, rememberScope, reprompt != null);
    if (key != null && this.gate.remembered.has(key)) {
      this.toastService.showToast({
        variant: "info",
        message: this.i18nService.t("agentAccessOperationAutoApproved"),
      });
      return;
    }
    const result = await this.gate.confirm(
      () =>
        ApproveAgentOperationComponent.open(this.dialogService, {
          requester,
          summary,
          rememberable: key != null,
          deadline,
        }),
      deadline,
      signal,
    );
    if (!result?.approved) {
      throw result == null && !signal.aborted && Date.now() >= deadline
        ? new AgentOperationExpiredError("the request expired before it was answered")
        : new AgentOperationDeniedError("the user did not approve the request");
    }
    await this.afterApproval(reprompt, deadline, signal);
    if (key != null && result.rememberMs != null) {
      this.gate.remembered.add(key, result.rememberMs);
    }
  }

  /** The Read switch, which is off when the setting does not answer before the deadline. */
  private readsAreAllowed(deadline: number): Promise<boolean> {
    return firstValueFrom(
      this.settings.agentAccessCapabilities$.pipe(
        take(1),
        map((capabilities) => capabilities.read),
        timeout({ first: new Date(deadline), with: () => of(false) }),
      ),
      { defaultValue: false },
    );
  }

  private async afterApproval(
    reprompt: CipherView | undefined,
    deadline: number,
    signal: AbortSignal,
  ): Promise<void> {
    if (reprompt != null && !(await this.passwordRepromptService.passwordRepromptCheck(reprompt))) {
      throw new AgentOperationDeniedError("the master password prompt was not completed");
    }
    // The reprompt has no deadline; past it, no one would receive the answer.
    if (Date.now() >= deadline) {
      throw new AgentOperationExpiredError("the request expired before it was answered");
    }
    if (signal.aborted) {
      throw new AgentOperationDeniedError("the vault was locked or the account changed");
    }
  }

  private async rememberKey(
    operation: AgentOperation,
    requester: AgentRequester,
    scope: string | undefined,
    reprompts: boolean,
  ): Promise<string | undefined> {
    if (scope == null || reprompts || operation.tier !== AgentCapabilityTier.Read) {
      return undefined;
    }
    const behavior = await firstValueFrom(this.settings.agentAccessPromptBehavior$);
    const signer = verifiedSigner(requester.app.signer);
    if (
      behavior !== AgentAccessPromptType.RememberUntilLock ||
      signer?.kind !== "developerId" ||
      signer.id == null
    ) {
      return undefined;
    }
    return `agent:op:${operation.name}:${signer.id}:${scope}`;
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
