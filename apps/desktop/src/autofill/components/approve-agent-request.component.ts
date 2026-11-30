import { NgClass, NgTemplateOutlet } from "@angular/common";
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

import { IconComponent } from "@bitwarden/angular/vault/components/icon.component";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CipherRepromptType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  AutofocusDirective,
  BadgeModule,
  BitwardenIcon,
  ButtonModule,
  CalloutModule,
  CardComponent,
  CheckboxModule,
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
  DisclosureComponent,
  DisclosureTriggerForDirective,
  FormControlModule,
  IconButtonModule,
  IconModule,
  LinkModule,
  RadioButtonModule,
  SvgModule,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { agentLogoFor } from "../models/agent-logo";
import {
  AgentCredentialField,
  AgentProcess,
  AgentPurpose,
  AgentRequester,
  verifiedSigner,
} from "../models/agent-request";

export type AgentRequestCandidate = {
  id: string;
  /** Drives the favicon shown beside the name. */
  cipher: CipherView;
  name: string;
  username?: string;
  /** What is released if this item is chosen. */
  fields: AgentCredentialField[];
};

export type ApproveAgentRequestParams = {
  requester: AgentRequester;
  /** At least one. Zero matches never reach the dialog. */
  candidates: AgentRequestCandidate[];
  /** `run` hands the secrets to a command; `share` returns the real values to the app. */
  mode: AgentRequestMode;
  purpose?: AgentPurpose;
  /** True only when a remembered approval can apply: one match, a verified signer, the setting on. */
  rememberable: boolean;
  /** Epoch ms after which nobody waits for an answer, shown so a slow reader isn't surprised. */
  deadline: number;
};

export type AgentRequestMode = "run" | "share";

export type ApproveAgentRequestResult = {
  approved: boolean;
  cipherId?: string;
  remember?: boolean;
};

const FIELDS: Record<AgentCredentialField, { label: string; icon: BitwardenIcon }> = {
  username: { label: "username", icon: "bwi-user" },
  password: { label: "password", icon: "bwi-key" },
  totp: { label: "verificationCodeTotp", icon: "bwi-clock" },
};

/** Only the mode changes the words; the layout is the same. */
const MODE_STYLES = Object.freeze({
  run: {
    title: "agentAccessCredentialTitle",
    unverifiedTitle: "agentAccessCredentialTitleUnverified",
    rememberScope: "agentAccessRememberScopeCommand",
    once: "agentAccessOnceRun",
  },
  share: {
    title: "agentAccessShareTitle",
    unverifiedTitle: "agentAccessShareTitleUnverified",
    rememberScope: "agentAccessRememberScopeShare",
    once: "agentAccessOnce",
  },
} satisfies Record<AgentRequestMode, Record<string, string>>);

@Component({
  selector: "app-approve-agent-request",
  templateUrl: "approve-agent-request.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AutofocusDirective,
    BadgeModule,
    ButtonModule,
    CalloutModule,
    CardComponent,
    CheckboxModule,
    DialogModule,
    DisclosureComponent,
    DisclosureTriggerForDirective,
    FormControlModule,
    I18nPipe,
    NgClass,
    NgTemplateOutlet,
    IconButtonModule,
    IconComponent,
    IconModule,
    LinkModule,
    RadioButtonModule,
    ReactiveFormsModule,
    SvgModule,
    TypographyModule,
  ],
})
export class ApproveAgentRequestComponent {
  protected readonly params = inject<ApproveAgentRequestParams>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<ApproveAgentRequestResult>>(DialogRef);
  private readonly i18nService = inject(I18nService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly toastService = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly app = describeApp(this.params.requester, this.i18nService);
  protected readonly style = MODE_STYLES[this.params.mode];
  protected readonly title = this.app.verified
    ? { key: this.style.title, arg: truncate(this.app.developer ?? "", MAX_TITLE_DEVELOPER_LENGTH) }
    : { key: this.style.unverifiedTitle, arg: undefined };
  /** Names and usernames can come from a shared item, so they are cleaned like the requester's text. */
  protected readonly candidates = this.params.candidates.map((c) => ({
    ...c,
    name: clean(c.name, MAX_ITEM_LENGTH),
    nameShortened: isShortened(c.name, MAX_ITEM_LENGTH),
    username: c.username ? clean(c.username, MAX_ITEM_LENGTH) : undefined,
    usernameShortened: c.username ? isShortened(c.username, MAX_ITEM_LENGTH) : false,
  }));
  protected readonly maxItemLength = MAX_ITEM_LENGTH;
  protected readonly maxNameLength = MAX_NAME_LENGTH;
  protected readonly many = this.candidates.length > 1;
  protected readonly form = new FormGroup({
    // With several matches nothing is chosen for the user.
    cipherId: new FormControl(this.many ? "" : (this.candidates[0]?.id ?? ""), {
      nonNullable: true,
    }),
    remember: new FormControl(false, { nonNullable: true }),
  });

  private readonly cipherId = toSignal(this.form.controls.cipherId.valueChanges, {
    initialValue: this.form.controls.cipherId.value,
  });
  private readonly rememberChecked = toSignal(this.form.controls.remember.valueChanges, {
    initialValue: this.form.controls.remember.value,
  });
  protected readonly selected = computed(() =>
    this.candidates.find((c) => c.id === this.cipherId()),
  );
  /** Allow stays off for a moment after the dialog opens, so a keystroke meant for something else can't approve. */
  private readonly allowReady = signal(false);
  /** With several matches Allow waits until the user has picked one, and until the delay has passed. */
  protected readonly canApprove = computed(() => this.selected() != null && this.allowReady());
  /** The first saved website address; the service returns it to the app along with the fields. */
  protected readonly website = computed(() => {
    const uri = this.selected()?.cipher.login?.uris?.[0]?.uri;
    return this.isRun || !uri ? undefined : clean(uri, MAX_ITEM_LENGTH);
  });
  /** In run mode the command receives the values as environment variables. */
  protected readonly isRun = this.params.mode === "run";
  /** The service decides whether a remembered approval can apply; an unverified signer never gets the option. */
  protected readonly remembersOffered = this.params.rememberable && this.app.verified;
  protected readonly remembering = computed(() => this.remembersOffered && this.rememberChecked());
  /** The password prompt follows for every requester, so say so before the user answers. */
  private readonly reprompts = computed(() => {
    const item = this.selected();
    return item != null && item.cipher.reprompt !== CipherRepromptType.None;
  });
  /** One line per field the chosen login would release; empty until one is chosen. */
  protected readonly shares = computed(() => this.describeFields(this.selected()?.fields));
  /** The username alone, so the list can say outright that no password goes with it. */
  protected readonly onlyUsername = computed(() => {
    const fields = this.selected()?.fields ?? [];
    return fields.length === 1 && fields[0] === "username";
  });
  /** The whole command, with shared variables marked so the user can see where the secret goes. */
  protected readonly commandSegments =
    this.params.mode === "run"
      ? commandParts(this.params.purpose?.command, Object.keys(this.params.purpose?.env ?? {}))
      : [];
  /** When the request stops waiting for an answer, as a local time. */
  private readonly answerBy = new Date(this.params.deadline).toLocaleTimeString([], {
    timeStyle: "short",
  });
  protected readonly programParts = breakable(this.app.programs);
  protected readonly pathParts = breakable(this.app.path ?? "");
  /**
   * The one line under the card. It exists from the first render, so a screen reader announces
   * the new text when the user ticks the box.
   */
  protected readonly note = computed(() => {
    if (this.remembering()) {
      return { key: this.style.rememberScope, arg: this.app.developer, strong: true };
    }
    return this.reprompts()
      ? { key: "agentAccessReprompt", arg: this.answerBy, strong: false }
      : { key: this.style.once, arg: this.answerBy, strong: false };
  });

  /** Id of the caption, which describes the dialog and, while it is off, the Allow button. */
  protected readonly noteId = "approve-agent-request_note";
  protected readonly hintId = "approve-agent-request_shares-hint";
  protected readonly chooseId = "approve-agent-request_choose-heading";
  protected readonly loginId = "approve-agent-request_login-heading";
  protected readonly requesterId = "approve-agent-request_requester-heading";
  protected readonly getsId = "approve-agent-request_gets-heading";

  constructor() {
    const timer = setTimeout(() => this.allowReady.set(true), ALLOW_DELAY_MS);
    this.destroyRef.onDestroy(() => clearTimeout(timer));
    // The dialog service doesn't pass a description through, so it goes on the container directly.
    afterNextRender(() => {
      this.host.nativeElement
        .closest('[role="dialog"]')
        ?.setAttribute("aria-describedby", this.noteId);
    });
  }

  /**
   * Plain text under a shared value. The username-only line says outright that no password goes
   * along. In run mode the `$NAME` line and the bold variable in the command already say where
   * each value goes, so no note repeats it.
   */
  protected noteFor(field: AgentCredentialField): string | undefined {
    if (field === "username") {
      return this.onlyUsername() ? "agentAccessUsernameOnly" : undefined;
    }
    if (this.many || this.isRun) {
      return undefined;
    }
    return { password: "agentAccessPasswordNote", totp: "agentAccessTotpNote" }[field as string];
  }

  /** The fields a candidate would release, for the choose-a-login list. */
  protected fieldsOf(candidate: AgentRequestCandidate) {
    return this.describeFields(candidate.fields);
  }

  static open(dialogService: DialogService, params: ApproveAgentRequestParams) {
    return dialogService.open<ApproveAgentRequestResult, ApproveAgentRequestParams>(
      ApproveAgentRequestComponent,
      { data: params, ariaModal: true },
    );
  }

  /** The variable is only shown for a command, written `$NAME` as it appears in the command. */
  private describeFields(fields: AgentCredentialField[] = []) {
    const env = Object.entries(this.params.purpose?.env ?? {});
    return fields.map((field) => {
      const variable = env.find(([, f]) => f === field)?.[0];
      return {
        field,
        label: this.i18nService.t(FIELDS[field].label),
        icon: FIELDS[field].icon,
        variable: variable ? `$${clean(variable, MAX_NAME_LENGTH)}` : undefined,
        sensitive: field === "password",
      };
    });
  }

  protected approve() {
    const { cipherId } = this.form.getRawValue();
    if (!this.canApprove()) {
      return;
    }
    void this.dialogRef.close({ approved: true, cipherId, remember: this.remembering() });
  }

  protected copyPath(path: string) {
    this.platformUtilsService.copyToClipboard(path, { allowHistory: true });
    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("agentAccessPathCopied"),
    });
  }

  protected deny() {
    void this.dialogRef.close({ approved: false });
  }
}

/** How long Allow stays disabled after the dialog opens. */
const ALLOW_DELAY_MS = 700;
export const MAX_NAME_LENGTH = 64;
/** Item names and usernames wrap in full; this is only a safety cap against absurd input. */
const MAX_ITEM_LENGTH = 512;
const MAX_PATH_LENGTH = 512;
/** Generous, so the whole command is on screen. Anything longer ends in a visible ellipsis. */
const MAX_COMMAND_LENGTH = 4000;
/** Longer developer names would push the question out of the two lines a dialog title keeps. */
const MAX_TITLE_DEVELOPER_LENGTH = 28;

/**
 * Control, format (bidi, zero-width, tag) and filler characters can reorder or hide text. The
 * zero-width joiner and the emoji variation selector stay because emoji in item names need them.
 */
const INVISIBLE =
  /(?!\u200d|\ufe0f)(?:[\p{Cc}\p{Cf}\p{Variation_Selector}\u115f\u1160\u3164\u2028\u2029])/gu;

/** Text from the requester or a shared item: strip what hides or reorders text, and cap it. */
export function clean(text: string, max: number): string {
  return truncate(text.replace(INVISIBLE, ""), max);
}

/** True when cleaning and capping would cut the text, so the dialog can say so. */
function isShortened(text: string, max: number): boolean {
  return [...text.replace(INVISIBLE, "")].length > max;
}

/** Cuts by code point so a surrogate pair is never split. */
function truncate(text: string, max: number): string {
  const points = [...text];
  return points.length > max ? `${points.slice(0, max).join("")}…` : text;
}

/**
 * A command is shown as sent. Stripping characters would change what runs, so control and bidi
 * characters appear as visible escapes instead.
 */
function visible(text: string, max: number): string {
  return truncate(
    text.replace(
      INVISIBLE,
      (c) => `⟨U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}⟩`,
    ),
    max,
  );
}

/** Splits text after separators so a browser can wrap a long path or URL there, not mid-word. */
export function breakable(text: string): string[] {
  return text.split(/(?<=[\\/?&=:])/).filter((part) => part !== "");
}

export type CommandPart = { segments: string[]; variable: boolean };

/** Marks the shared variables in a command so the user can see where the secret goes. */
export function commandParts(command: string | undefined, variables: string[]): CommandPart[] {
  if (!command) {
    return [];
  }
  const text = visible(command, MAX_COMMAND_LENGTH);
  const escaped = variables.map((v) =>
    visible(v, MAX_NAME_LENGTH).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  const names = escaped.join("|");
  // $NAME, ${NAME}, $env:NAME (PowerShell) and %NAME% (cmd), but not $NAME_2 for NAME.
  const pattern =
    escaped.length > 0
      ? new RegExp(`(\\$\\{(?:${names})\\}|\\$(?:env:)?(?:${names})(?!\\w)|%(?:${names})%)`, "i")
      : undefined;
  const pieces = pattern ? text.split(pattern) : [text];
  return pieces
    .map((piece, i) => ({ segments: breakable(piece), variable: pattern != null && i % 2 === 1 }))
    .filter((part) => part.segments.length > 0);
}

/**
 * Only the signer is verified. The process names come from the requester, so a signed app can call
 * itself anything: the developer is the one verified fact, and every other name is shown as data.
 * The chain lists every program the walk passed, including the ones it skipped by name.
 */
export function describeApp(requester: AgentRequester, i18n: I18nService) {
  const { app, chain, bundledCli } = requester;
  const index = chain.findIndex((hop) => hop.pid === app.pid);
  const signer = verifiedSigner(app.signer);
  let developer: string | undefined;
  let signature: string;
  if (signer?.organization) {
    developer = clean(signer.organization, MAX_NAME_LENGTH);
    signature = i18n.t("agentAccessSignedBy", developer);
  } else if (signer?.id) {
    const id = clean(signer.id, 32);
    developer = i18n.t("agentAccessTeamName", id);
    signature = i18n.t("agentAccessTeam", id);
  } else {
    signature = i18n.t(
      app.signer?.kind === "adHoc" ? "agentAccessSignedAdHoc" : "agentAccessNoVerifiedSignature",
    );
  }
  const names = (hops: AgentProcess[]) =>
    hops.map((hop) => clean(hop.name, MAX_NAME_LENGTH)).filter((name) => name !== "");
  // The bundled CLI is the peer only when the OS checked it, so it is the one name left out.
  const below = chain.slice(bundledCli ? 1 : 0, Math.max(index, 0));
  const path = app.exe ? clean(app.exe, MAX_PATH_LENGTH) : undefined;
  const verified = developer != null;
  return {
    name: clean(app.name, MAX_NAME_LENGTH),
    nameShortened: isShortened(app.name, MAX_NAME_LENGTH),
    /** Named by the native side from the verified signature, never from the name above. */
    logo: verified ? agentLogoFor(requester) : undefined,
    developer,
    verified,
    signature,
    path,
    /** The programs between the app and the peer, nearest the app first. */
    via: names(below).reverse().join(" → "),
    /** Every program the walk passed, outermost first. */
    programs: names(chain.length > 0 ? [...chain].reverse() : [app]).join(" → "),
  };
}
