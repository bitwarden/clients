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
  CheckboxModule,
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
  FormControlModule,
  FormFieldModule,
  IconButtonModule,
  IconModule,
  RadioButtonModule,
  SegmentedCardComponent,
  SvgModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { AgentOperationRow, AgentOperationSummary } from "../models/agent-operation-summary";
import { AgentRequester } from "../models/agent-request";
import { REMEMBER_DURATIONS } from "../services/agent-request-gate.service";

import {
  breakable,
  clean,
  describeApp,
  MAX_NAME_LENGTH,
  startAllowDelay,
} from "./approve-agent-request.component";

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
  /** The duration the user picked; absent when nothing is remembered. */
  rememberMs?: number;
};

/** How long Allow stays disabled after the dialog opens. A destructive request waits longer. */
const ALLOW_DELAY_MS = { info: 700, warn: 700, danger: 2000 } as const;
/** Values wrap in full; this is only a safety cap against absurd input. A cut value says so. */
const MAX_VALUE_LENGTH = 4000;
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
    CheckboxModule,
    DialogModule,
    FormControlModule,
    FormFieldModule,
    I18nPipe,
    IconButtonModule,
    IconModule,
    RadioButtonModule,
    NgTemplateOutlet,
    ReactiveFormsModule,
    SegmentedCardComponent,
    SvgModule,
    TypographyModule,
  ],
})
export class ApproveAgentOperationComponent {
  protected readonly params = inject<ApproveAgentOperationParams>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<ApproveAgentOperationResult>>(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly i18n = inject(I18nService);

  protected readonly app = describeApp(this.params.requester, this.i18n);
  protected readonly severity = this.params.summary.severity;
  protected readonly title = clean(this.params.summary.title, MAX_VALUE_LENGTH);
  private readonly allRows = this.params.summary.rows.map((row) => {
    const cut = (raw: string | undefined, cleaned: string | undefined) =>
      raw != null && cleaned != null && cleaned.endsWith("…") && !raw.endsWith("…");
    const value = row.value == null ? undefined : clean(row.value, MAX_VALUE_LENGTH);
    const before = row.before == null ? undefined : clean(row.before, MAX_VALUE_LENGTH);
    const after = row.after == null ? undefined : clean(row.after, MAX_VALUE_LENGTH);
    const values = row.values?.map((v) => clean(v, MAX_VALUE_LENGTH));
    return {
      ...row,
      value,
      before,
      after,
      values,
      valueParts: value == null ? undefined : breakable(value),
      beforeParts: before == null ? undefined : breakable(before),
      afterParts: after == null ? undefined : breakable(after),
      valueListParts: values?.map(breakable),
      cut:
        cut(row.value, value) ||
        cut(row.before, before) ||
        cut(row.after, after) ||
        (row.values ?? []).some((raw, i) => cut(raw, values?.[i])),
    };
  });
  /** Lifted out of the card. An agent-supplied row is never promoted, so it stays a marked row. */
  private readonly lifted = (row: { kind?: string; fromAgent?: boolean }) =>
    (row.kind === "consequence" || row.kind === "withheld") && !row.fromAgent;
  protected readonly consequences = this.allRows
    .filter((row) => row.kind === "consequence" && !row.fromAgent)
    .map((row) => row.value ?? "");
  protected readonly withheld = this.allRows
    .filter((row) => row.kind === "withheld" && !row.fromAgent)
    .map((row) => row.value ?? "");
  protected readonly rows = this.allRows.filter((row) => !this.lifted(row));
  protected readonly hasLead = this.consequences.length > 0 || this.withheld.length > 0;
  protected readonly hasAgentValues = this.rows.some((row) => row.fromAgent);
  protected readonly calloutTitle = this.i18n.t("agentAccessOperationCheckTitle");
  protected readonly unverifiedTitle = this.i18n.t("agentAccessOperationUnverifiedTitle");
  protected readonly requesterNameLimit = MAX_NAME_LENGTH;
  protected readonly maxValueLength = MAX_VALUE_LENGTH;
  protected readonly mask = MASK;
  protected readonly form = new FormGroup({
    remember: new FormControl(false, { nonNullable: true }),
    rememberMs: new FormControl<number | null>(null),
  });

  protected readonly confirmText =
    this.params.summary.confirmText == null
      ? undefined
      : clean(this.params.summary.confirmText, MAX_VALUE_LENGTH);
  protected readonly confirmParts = this.confirmText == null ? [] : breakable(this.confirmText);
  private readonly typed = signal("");
  private readonly allowReady = signal(false);
  protected readonly confirmPending = computed(
    () => this.confirmText != null && this.typed().trim() !== this.confirmText,
  );
  protected readonly canApprove = computed(
    () =>
      this.allowReady() && (this.confirmText == null || this.typed().trim() === this.confirmText),
  );
  private readonly revealed = signal<ReadonlySet<AgentOperationRow>>(new Set());
  private readonly rememberChecked = toSignal(this.form.controls.remember.valueChanges, {
    initialValue: false,
  });
  private readonly rememberMs = toSignal(this.form.controls.rememberMs.valueChanges, {
    initialValue: null,
  });
  protected readonly rememberDurations = REMEMBER_DURATIONS;
  /** An unverified signer never gets the option, whatever the service said. */
  protected readonly remembersOffered = this.params.rememberable && this.app.verified;
  protected readonly rememberTicked = computed(
    () => this.remembersOffered && this.rememberChecked(),
  );
  /** Remembering needs a duration; ticking the box alone remembers nothing. */
  protected readonly remembering = computed(
    () => this.rememberTicked() && this.rememberMs() != null,
  );
  private readonly answerBy = new Date(this.params.deadline).toLocaleTimeString([], {
    timeStyle: "short",
  });
  protected readonly note = computed(() => {
    const duration = REMEMBER_DURATIONS.find((d) => d.ms === this.rememberMs());
    if (this.remembering() && duration != null) {
      return {
        key: "agentAccessOperationRememberScope",
        arg: this.i18n.t(duration.labelKey),
        arg2: this.app.developer,
        strong: true,
      };
    }
    if (this.rememberTicked()) {
      return {
        key: "agentAccessRememberPickDuration",
        arg: undefined,
        arg2: undefined,
        strong: false,
      };
    }
    return this.params.summary.reprompts
      ? { key: "agentAccessReprompt", arg: this.answerBy, arg2: undefined, strong: false }
      : { key: "agentAccessOperationOnce", arg: this.answerBy, arg2: undefined, strong: false };
  });

  protected readonly noteId = "approve-agent-operation_note";
  protected readonly requesterId = "approve-agent-operation_requester-heading";
  protected readonly detailsId = "approve-agent-operation_details-heading";
  protected readonly confirmId = "approve-agent-operation_input_confirm";
  protected readonly consequenceId = "approve-agent-operation_consequence";
  protected readonly confirmHintId = "approve-agent-operation_confirm-hint";
  protected readonly legendId = "approve-agent-operation_legend";

  constructor() {
    afterNextRender(() => {
      startAllowDelay(this.destroyRef, ALLOW_DELAY_MS[this.params.summary.severity], () =>
        this.allowReady.set(true),
      );
      this.host.nativeElement
        .closest('[role="dialog"]')
        ?.setAttribute(
          "aria-describedby",
          this.hasLead ? this.consequenceId + " " + this.noteId : this.noteId,
        );
    });
  }

  protected onTyped(event: Event) {
    this.typed.set((event.target as HTMLInputElement).value);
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
    void this.dialogRef.close({
      approved: true,
      rememberMs: this.remembering() ? (this.rememberMs() ?? undefined) : undefined,
    });
  }

  protected deny() {
    void this.dialogRef.close({ approved: false });
  }
}
