import { NgTemplateOutlet } from "@angular/common";
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormControl, FormGroup, ReactiveFormsModule } from "@angular/forms";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  AutofocusDirective,
  BadgeModule,
  ButtonModule,
  CalloutModule,
  CardComponent,
  CheckboxModule,
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
  FormControlModule,
  IconButtonModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { AgentOperationRow, AgentOperationSummary } from "../models/agent-operation-summary";
import { AgentRequester } from "../models/agent-request";

import { clean, describeApp } from "./approve-agent-request.component";

export type ApproveAgentOperationParams = {
  requester: AgentRequester;
  summary: AgentOperationSummary;
  /** True only when a remembered approval can apply to this request. */
  rememberable: boolean;
  /** Epoch ms after which nobody waits for an answer. */
  deadline: number;
};

export type ApproveAgentOperationResult = {
  approved: boolean;
  remember?: boolean;
};

/** How long Allow stays disabled after the dialog opens. A destructive request waits longer. */
const ALLOW_DELAY_MS = { info: 700, warn: 700, danger: 2000 } as const;
/** Values wrap in full; this is only a safety cap against absurd input. */
const MAX_VALUE_LENGTH = 512;
const MASK = "••••••••";

/**
 * Asks the user to approve one vault operation an agent requested. The handler describes the
 * operation as a summary of rows; this component adds who is asking and the Allow and Deny
 * buttons, so every operation is approved in the same way.
 */
@Component({
  selector: "app-approve-agent-operation",
  templateUrl: "approve-agent-operation.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AutofocusDirective,
    BadgeModule,
    ButtonModule,
    CalloutModule,
    CardComponent,
    CheckboxModule,
    DialogModule,
    FormControlModule,
    I18nPipe,
    IconButtonModule,
    NgTemplateOutlet,
    ReactiveFormsModule,
    TypographyModule,
  ],
})
export class ApproveAgentOperationComponent {
  protected readonly params = inject<ApproveAgentOperationParams>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<ApproveAgentOperationResult>>(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly app = describeApp(this.params.requester, inject(I18nService));
  protected readonly severity = this.params.summary.severity;
  protected readonly title = clean(this.params.summary.title, MAX_VALUE_LENGTH);
  protected readonly rows = this.params.summary.rows.map((row) => ({
    ...row,
    value: row.value == null ? undefined : clean(row.value, MAX_VALUE_LENGTH),
    before: row.before == null ? undefined : clean(row.before, MAX_VALUE_LENGTH),
    after: row.after == null ? undefined : clean(row.after, MAX_VALUE_LENGTH),
  }));
  protected readonly mask = MASK;
  protected readonly form = new FormGroup({
    remember: new FormControl(false, { nonNullable: true }),
  });

  private readonly allowReady = signal(false);
  protected readonly canApprove = computed(() => this.allowReady());
  private readonly revealed = signal<ReadonlySet<AgentOperationRow>>(new Set());
  private readonly rememberChecked = toSignal(this.form.controls.remember.valueChanges, {
    initialValue: false,
  });
  /** An unverified signer never gets the option, whatever the service said. */
  protected readonly remembersOffered = this.params.rememberable && this.app.verified;
  protected readonly remembering = computed(() => this.remembersOffered && this.rememberChecked());
  private readonly answerBy = new Date(this.params.deadline).toLocaleTimeString([], {
    timeStyle: "short",
  });
  protected readonly note = computed(() => {
    if (this.remembering()) {
      return { key: "agentAccessOperationRememberScope", arg: this.app.developer, strong: true };
    }
    return this.params.summary.reprompts
      ? { key: "agentAccessReprompt", arg: this.answerBy, strong: false }
      : { key: "agentAccessOperationOnce", arg: this.answerBy, strong: false };
  });

  protected readonly noteId = "approve-agent-operation_note";
  protected readonly requesterId = "approve-agent-operation_requester-heading";
  protected readonly detailsId = "approve-agent-operation_details-heading";

  constructor() {
    const timer = setTimeout(
      () => this.allowReady.set(true),
      ALLOW_DELAY_MS[this.params.summary.severity],
    );
    this.destroyRef.onDestroy(() => clearTimeout(timer));
    afterNextRender(() => {
      this.host.nativeElement
        .closest('[role="dialog"]')
        ?.setAttribute("aria-describedby", this.noteId);
    });
  }

  protected isRevealed(row: AgentOperationRow): boolean {
    return this.revealed().has(row);
  }

  protected toggle(row: AgentOperationRow) {
    const next = new Set(this.revealed());
    if (!next.delete(row)) {
      next.add(row);
    }
    this.revealed.set(next);
  }

  static open(dialogService: DialogService, params: ApproveAgentOperationParams) {
    return dialogService.open<ApproveAgentOperationResult, ApproveAgentOperationParams>(
      ApproveAgentOperationComponent,
      { data: params, ariaModal: true },
    );
  }

  protected approve() {
    if (!this.canApprove()) {
      return;
    }
    void this.dialogRef.close({ approved: true, remember: this.remembering() });
  }

  protected deny() {
    void this.dialogRef.close({ approved: false });
  }
}
