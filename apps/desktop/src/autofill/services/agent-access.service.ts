import { inject, Injectable, OnDestroy } from "@angular/core";
import {
  combineLatest,
  concatMap,
  distinctUntilChanged,
  filter,
  firstValueFrom,
  mergeMap,
  of,
  skip,
  Subject,
  take,
  takeUntil,
  timeout,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CommandDefinition, MessageListener } from "@bitwarden/common/platform/messaging";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";
import { CipherRepromptType, CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { DialogService, ToastService } from "@bitwarden/components";
import { CopyCipherFieldService, PasswordRepromptService } from "@bitwarden/vault";

import { DesktopSettingsService } from "../../platform/services/desktop-settings.service";
import {
  AgentRequestCandidate,
  ApproveAgentRequestComponent,
} from "../components/approve-agent-request.component";
import {
  AgentAccessPromptType,
  AgentCapabilities,
  AgentCapabilityTier,
} from "../models/agent-access-setting";
import {
  AgentCredential,
  AgentCredentialField,
  AgentCredentialQuery,
  AgentOutcome,
  AgentOutcomeStatus,
  AgentPurpose,
  AgentCredentialRequestKind,
  AgentOperationRequestKind,
  AgentRequest,
  AgentRequester,
  verifiedSigner,
} from "../models/agent-request";
import { AGENT_ACCESS_IPC_CHANNELS } from "../models/ipc-channels";

import { AgentDenialLimiter } from "./agent-denial-limiter";
import { AgentOperationService } from "./agent-ops/agent-operation.service";
import { AgentGateRequest, AgentRequestGate } from "./agent-request-gate.service";

const MAX_CANDIDATES = 10;
const TIER_TOAST_INTERVAL_MS = 10_000;

const ALL_TIERS_OFF: AgentCapabilities = {
  read: false,
  write: false,
  delete: false,
  sends: false,
};

type Release = { cipher: CipherView; fields: AgentCredentialField[] };

/** Answers local agent requests, for logins and for vault operations, through the shared gate. */
@Injectable({ providedIn: "root" })
export class AgentAccessService implements OnDestroy {
  private readonly accountService = inject(AccountService);
  private readonly cipherService = inject(CipherService);
  private readonly denialLimiter = inject(AgentDenialLimiter);
  private readonly copyCipherFieldService = inject(CopyCipherFieldService);
  private readonly dialogService = inject(DialogService);
  private readonly gate = inject(AgentRequestGate);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly messageListener = inject(MessageListener);
  private readonly operations = inject(AgentOperationService);
  private readonly passwordRepromptService = inject(PasswordRepromptService);
  private readonly settings = inject(DesktopSettingsService);
  private readonly toastService = inject(ToastService);
  private readonly totpService = inject(TotpService);
  private readonly destroy$ = new Subject<void>();
  private lastTierToastAt = 0;

  async init() {
    this.messageListener
      .messages$(new CommandDefinition<AgentRequest>(AGENT_ACCESS_IPC_CHANNELS.REQUEST))
      .pipe(
        mergeMap((request) => this.answer(request)),
        takeUntil(this.destroy$),
      )
      .subscribe();

    // A block belongs to one setup of agent access, so a fresh start or another account lifts it.
    this.settings.agentAccessEnabled$
      .pipe(
        filter((enabled) => !enabled),
        takeUntil(this.destroy$),
      )
      .subscribe(() => this.denialLimiter.clear());
    this.accountService.activeAccount$
      .pipe(
        distinctUntilChanged((a, b) => a?.id === b?.id),
        skip(1),
        takeUntil(this.destroy$),
      )
      .subscribe(() => this.denialLimiter.clear());

    combineLatest([this.settings.agentAccessEnabled$, this.accountService.activeAccount$])
      .pipe(
        // Errors are handled per emission so one failed IPC call cannot end the subscription.
        concatMap(async ([enabled, account]) => {
          try {
            const running = await ipc.autofill.agentAccess.isLoaded();
            if (enabled && account != null && !running) {
              if (!(await ipc.autofill.agentAccess.init())) {
                await this.listenerFailed();
              }
            } else if (!(enabled && account != null)) {
              // Close an open prompt and refuse the queued ones, or they would outlive the listener.
              this.gate.cancelAll();
              if (running) {
                await ipc.autofill.agentAccess.stop();
              }
            }
          } catch (e: unknown) {
            this.logService.error("Agent access listener lifecycle failed", e);
          }
        }),
        takeUntil(this.destroy$),
      )
      .subscribe();

    await ipc.autofill.agentAccess.ready();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** The listener could not start, so turn the switch back off instead of showing a dead setup. */
  private async listenerFailed() {
    this.toastService.showToast({
      variant: "error",
      title: this.i18nService.t("errorOccurred"),
      message: this.i18nService.t("agentAccessListenerFailed"),
    });
    await this.settings.setAgentAccessEnabled(false);
  }

  private async answer(request: AgentRequest): Promise<void> {
    await this.gate.run<AgentOutcome>(this.gateRequest(request));
  }

  private async refusalBeforeGate(request: AgentRequest): Promise<AgentOutcome | undefined> {
    if (request.kind.type === "credential" && runPurpose(request.requester, request.kind) == null) {
      return { status: AgentOutcomeStatus.Refused };
    }
    // Not counted again, or a requester that keeps asking would never be let back in.
    if (this.blockedFromPrompting(request)) {
      return { status: AgentOutcomeStatus.Denied };
    }
    return this.tierRefusal(request);
  }

  /**
   * The block only stops requests that would open a prompt or pull the user to an unlock. `status`
   * (which also feeds the tool list) and `lock` do neither, so a blocked agent still gets them.
   */
  private blockedFromPrompting(request: AgentRequest): boolean {
    if (this.neverPrompts(request)) {
      return false;
    }
    return this.denialLimiter.isBlocked(request.requester);
  }

  private neverPrompts({ kind }: AgentRequest): boolean {
    return (
      kind.type === "operation" &&
      this.operations.tierOf(kind.op) === "session" &&
      this.operations.unlockMessagesOf(kind.op) == null
    );
  }

  /** Whether the unlock wait of this request is what the gate answers `locked` for. */
  private waitsForUnlock({ kind }: AgentRequest): boolean {
    return (
      kind.type === "operation" &&
      this.operations.tierOf(kind.op) === "session" &&
      this.operations.unlockMessagesOf(kind.op) != null
    );
  }

  private recordAnswer(request: AgentRequest, status: AgentOutcomeStatus) {
    if (this.denialLimiter.record(request.requester, status)) {
      this.toastService.showToast({
        variant: "warning",
        message: this.i18nService.t(
          "agentAccessRateLimited",
          request.requester.agent?.name ?? request.requester.app.name,
        ),
      });
    }
  }

  private async tierRefusal(
    request: AgentRequest,
    userId?: UserId,
  ): Promise<AgentOutcome | undefined> {
    if (request.kind.type !== "operation") {
      return undefined;
    }
    const tier = this.operations.tierOf(request.kind.op);
    if (tier == null || tier === "session") {
      return undefined;
    }
    // Agent access itself being off is the gate's refusal, not a tier hint.
    if (!(await firstValueFrom(this.settings.agentAccessEnabled$, { defaultValue: false }))) {
      return undefined;
    }
    // Tiers are stored per account, and that state never emits without an active one.
    const account = await firstValueFrom(this.accountService.activeAccount$, {
      defaultValue: null,
    });
    if (account == null || (userId != null && account.id !== userId)) {
      return { status: AgentOutcomeStatus.Locked };
    }
    // A read is never refused for its switch: off means each read asks, on means none does.
    if (tier === AgentCapabilityTier.Read) {
      return undefined;
    }
    const capabilities = await firstValueFrom(
      this.settings.agentAccessCapabilities$.pipe(
        take(1),
        timeout({ first: new Date(request.deadline), with: () => of(ALL_TIERS_OFF) }),
      ),
      { defaultValue: ALL_TIERS_OFF },
    );
    if (capabilities[tier]) {
      return undefined;
    }
    // A looping agent would otherwise show a toast per request.
    if (Date.now() - this.lastTierToastAt >= TIER_TOAST_INTERVAL_MS) {
      this.lastTierToastAt = Date.now();
      this.toastService.showToast({
        variant: "info",
        message: this.i18nService.t("agentAccessDisabledTier"),
      });
    }
    return { status: AgentOutcomeStatus.Disabled };
  }

  private gateRequest(request: AgentRequest): AgentGateRequest<AgentOutcome> {
    // Block and tier are checked again here: a request may have queued or waited for unlock while
    // the user denied others or switched the tier off. Only an answer from the dialog counts toward
    // a block, and it is counted before the next queued request starts, or that one would still
    // open a dialog. Refusals for being disabled, for an error or from the gate are not the user's,
    // and neither is a dialog the gate closed on a lock or account switch. A sync or unlock that
    // gave up waiting for the unlock is the exception, counted below as an unanswered prompt.
    let handled = false;
    const guarded = async (
      userId: UserId | undefined,
      signal: AbortSignal,
      run: () => Promise<AgentOutcome>,
    ): Promise<AgentOutcome> => {
      handled = true;
      if (this.blockedFromPrompting(request)) {
        return { status: AgentOutcomeStatus.Denied };
      }
      const refusal = await this.tierRefusal(request, userId);
      if (refusal != null) {
        return refusal;
      }
      const outcome = await run();
      if (signal.aborted) {
        return outcome;
      }
      this.recordAnswer(request, outcome.status);
      return outcome;
    };
    const tierOn = (userId: UserId | undefined) => async () =>
      (await this.tierRefusal(request, userId)) == null;
    const afterReply: Array<() => Promise<void>> = [];
    const queueAfterReply = (action: () => Promise<void>): void => {
      afterReply.push(action);
    };
    const common = {
      label: `agent ${request.kind.type} request`,
      refuseEarly: () => this.refusalBeforeGate(request),
      requestId: request.requestId,
      enabled: this.settings.agentAccessEnabled$,
      deadline: request.deadline,
      refused: { status: AgentOutcomeStatus.Denied },
      locked: { status: AgentOutcomeStatus.Locked },
      expired: { status: AgentOutcomeStatus.Timeout },
      expiredMessage: "agentAccessRequestExpired",
      respond: async (outcome: AgentOutcome) => {
        if (
          !handled &&
          outcome.status === AgentOutcomeStatus.Locked &&
          this.waitsForUnlock(request)
        ) {
          this.recordAnswer(request, AgentOutcomeStatus.Timeout);
        }
        try {
          await ipc.autofill.agentAccess.respond(request.requestId, outcome);
        } finally {
          // Once the invoke has resolved, main holds the answer and delivers it itself, so work
          // that reloads the renderer can no longer lose it. If the invoke rejects the agent never
          // gets the reply and times out, but a lock still runs: locking is the safe direction.
          if (outcome.status === AgentOutcomeStatus.Approved) {
            await this.runAfterReply(afterReply);
          }
        }
      },
    };

    if (request.kind.type === "operation" && !this.operations.requiresUnlock(request.kind.op)) {
      const operation = request as AgentRequest<AgentOperationRequestKind>;
      return {
        ...common,
        handle: (userId, signal) =>
          guarded(userId, signal, () =>
            this.operations.run(operation, userId, signal, tierOn(userId), queueAfterReply),
          ),
      };
    }
    const unlockMessages = (request.kind.type === "operation"
      ? this.operations.unlockMessagesOf(request.kind.op)
      : undefined) ?? {
      required: "agentAccessUnlockRequired",
      timeout: "agentAccessUnlockTimeout",
    };
    return {
      ...common,
      unlock: {
        requiredMessage: unlockMessages.required,
        timeoutMessage: unlockMessages.timeout,
      },
      handle: (userId, signal) =>
        guarded(userId, signal, () =>
          this.handle(request, userId, signal, tierOn(userId), queueAfterReply),
        ),
    };
  }

  private async handle(
    request: AgentRequest,
    userId: UserId,
    signal: AbortSignal,
    tierOn: () => Promise<boolean>,
    afterReply: (action: () => Promise<void>) => void,
  ): Promise<AgentOutcome> {
    switch (request.kind.type) {
      case "credential":
        return this.handleCredential(
          request as AgentRequest<AgentCredentialRequestKind>,
          userId,
          signal,
        );
      case "operation":
        return this.operations.run(
          request as AgentRequest<AgentOperationRequestKind>,
          userId,
          signal,
          tierOn,
          afterReply,
        );
    }
  }

  private async runAfterReply(actions: Array<() => Promise<void>>) {
    for (const action of actions.splice(0)) {
      try {
        await action();
      } catch (e: unknown) {
        this.logService.error("Agent operation failed after its answer was sent", e);
      }
    }
  }

  private async handleCredential(
    request: AgentRequest<AgentCredentialRequestKind>,
    userId: UserId,
    signal: AbortSignal,
  ): Promise<AgentOutcome> {
    const { kind, requester, deadline } = request;
    const purpose = runPurpose(requester, kind);
    if (purpose == null) {
      return { status: AgentOutcomeStatus.Refused };
    }

    const ciphers = await this.find(kind.query, userId);
    if (ciphers.length === 0) {
      return { status: AgentOutcomeStatus.NotFound };
    }
    // The dialog shows the fields; values are read on approval, so a TOTP code is current.
    const available = await Promise.all(ciphers.map((cipher) => this.release(cipher)));
    const releases = narrow(available, purpose.fields);
    if (releases.length === 0) {
      return { status: AgentOutcomeStatus.NotFound };
    }

    const promptType = await firstValueFrom(this.settings.agentAccessPromptBehavior$);
    const remembering = promptType === AgentAccessPromptType.RememberUntilLock;
    const scopeOf = (release: Release) =>
      remembering ? rememberScope(requester, purpose, release.fields) : undefined;
    const [only] = releases;
    const scope = scopeOf(only);
    // Remembering needs exactly one match and no master password prompt, or it could never apply.
    const rememberable =
      scope != null && releases.length === 1 && only.cipher.reprompt === CipherRepromptType.None;
    if (rememberable && this.gate.remembered.has(`${scope}:${only.cipher.id}`)) {
      // Remembered approvals are silent, so say that one was used.
      this.toastService.showToast({
        variant: "info",
        message: this.i18nService.t("agentAccessAutoApproved", only.cipher.name),
      });
      return { status: AgentOutcomeStatus.Approved, credential: await this.credential(only) };
    }

    const result = await this.gate.confirm(
      () =>
        ApproveAgentRequestComponent.open(this.dialogService, {
          requester,
          candidates: releases.map(toCandidate),
          purpose,
          rememberable,
          deadline,
        }),
      deadline,
      signal,
    );
    const chosen = releases.find((r) => r.cipher.id === result?.cipherId);
    if (!result?.approved || chosen == null) {
      return { status: toStatus(result?.approved, deadline) };
    }
    if (!(await this.passwordRepromptService.passwordRepromptCheck(chosen.cipher))) {
      return { status: AgentOutcomeStatus.Denied };
    }
    // The reprompt has no deadline; past it, no one would receive the credential.
    if (Date.now() >= deadline) {
      return { status: AgentOutcomeStatus.Timeout };
    }
    // The reprompt can outlast a lock or an account switch.
    if (signal.aborted || !(await this.isActiveUser(userId))) {
      return { status: AgentOutcomeStatus.Locked };
    }
    const chosenScope = scopeOf(chosen);
    if (
      chosenScope != null &&
      result.rememberMs != null &&
      chosen.cipher.reprompt === CipherRepromptType.None
    ) {
      this.gate.remembered.add(`${chosenScope}:${chosen.cipher.id}`, result.rememberMs);
    }
    return { status: AgentOutcomeStatus.Approved, credential: await this.credential(chosen) };
  }

  private async isActiveUser(userId: UserId): Promise<boolean> {
    const account = await firstValueFrom(this.accountService.activeAccount$, {
      defaultValue: null,
    });
    return account?.id === userId;
  }

  private async find(query: AgentCredentialQuery, userId: UserId): Promise<CipherView[]> {
    const usable = (c: CipherView) => c.type === CipherType.Login && !c.isDeleted && !c.isArchived;

    if (query.domain != null) {
      const url = query.domain.includes("://") ? query.domain : `https://${query.domain}`;
      const ciphers = await this.cipherService.getAllDecryptedForUrl(url, userId);
      return ciphers.filter(usable).slice(0, MAX_CANDIDATES);
    }
    const search = query.search?.toLowerCase();
    const views: CipherViewLike[] = await firstValueFrom(
      this.cipherService.cipherListViews$(userId),
    );
    const ids = views
      .filter((v) =>
        query.id != null ? v.id === query.id : !!search && v.name?.toLowerCase().includes(search),
      )
      .filter(
        (v) =>
          CipherViewLikeUtils.getType(v) === CipherType.Login &&
          !CipherViewLikeUtils.isDeleted(v) &&
          !CipherViewLikeUtils.isArchived(v),
      )
      .slice(0, MAX_CANDIDATES)
      .map((v) => v.id)
      .filter((id): id is string => id != null);
    if (ids.length === 0) {
      return [];
    }
    const decrypted = await this.cipherService.getAllDecryptedForIds(userId, ids);
    const byId = new Map(decrypted.map((c) => [c.id, c]));
    return ids.map((id) => byId.get(id)).filter((c): c is CipherView => c != null && usable(c));
  }

  /** Honors `viewPassword` and TOTP licensing, as the vault does. */
  private async release(cipher: CipherView): Promise<Release> {
    const { login, viewPassword } = cipher;
    const totp = viewPassword && (await this.copyCipherFieldService.totpAllowed(cipher));
    const fields: AgentCredentialField[] = [];
    if (login.username) {
      fields.push("username");
    }
    if (viewPassword && login.password) {
      fields.push("password");
    }
    if (totp) {
      fields.push("totp");
    }
    return { cipher, fields };
  }

  private async credential({ cipher, fields }: Release): Promise<AgentCredential> {
    const { login } = cipher;
    return {
      credentialId: cipher.id,
      username: fields.includes("username") ? login.username : undefined,
      password: fields.includes("password") ? login.password : undefined,
      totp: fields.includes("totp") ? await this.totpCode(login.totp) : undefined,
    };
  }

  private async totpCode(secret: string | undefined): Promise<string | undefined> {
    if (!secret) {
      return undefined;
    }
    try {
      return (await firstValueFrom(this.totpService.getCode$(secret)))?.code;
    } catch (e) {
      this.logService.error("Failed to generate a TOTP code for an agent request", e);
      return undefined;
    }
  }
}

/** A dialog closed without an answer was dismissed, unless the deadline closed it. */
function toStatus(approved: boolean | undefined, deadline: number): AgentOutcomeStatus {
  if (approved === undefined && Date.now() >= deadline) {
    return AgentOutcomeStatus.Timeout;
  }
  return approved ? AgentOutcomeStatus.Approved : AgentOutcomeStatus.Denied;
}

function toCandidate({ cipher, fields }: Release): AgentRequestCandidate {
  return { id: cipher.id, cipher, name: cipher.name, username: cipher.login.username, fields };
}

/**
 * A login goes only to a command run by the bundled CLI, which sets the variables `env` names and
 * scrubs the command's output. Any other requester, or a request that names no variable, would
 * receive the values itself, so it gets none.
 */
function runPurpose(
  { bundledCli }: AgentRequester,
  { purpose }: AgentCredentialRequestKind,
): AgentPurpose | undefined {
  return bundledCli && purpose != null && Object.keys(purpose.env).length > 0 ? purpose : undefined;
}

/**
 * Remembered for the exact fields, command and environment approved. Only a Developer ID signer
 * is remembered: an executable path, a name or a platform signature (Apple-signed interpreters
 * and shells) is shared by any script they run. None when it can't be remembered.
 */
function rememberScope(
  { app }: AgentRequester,
  purpose: AgentPurpose,
  fields: AgentCredentialField[],
): string | undefined {
  const signer = verifiedSigner(app.signer);
  if (signer?.kind !== "developerId" || signer.id == null) {
    return undefined;
  }
  const what = JSON.stringify([purpose.command, purpose.env]);
  return `agent:run:${signer.kind}:${signer.id}:${[...fields].sort().join(",")}:${what}`;
}

/** Keeps only the fields the client asked for, and drops items that have none of them. */
function narrow(releases: Release[], wanted: string[] | undefined): Release[] {
  if (wanted == null || wanted.length === 0) {
    return releases;
  }
  return releases
    .map(({ cipher, fields }) => ({ cipher, fields: fields.filter((f) => wanted.includes(f)) }))
    .filter(({ fields }) => fields.length > 0);
}
