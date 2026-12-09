import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormControl, ReactiveFormsModule } from "@angular/forms";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import {
  ButtonModule,
  DialogModule,
  DialogRef,
  DialogService,
  FormFieldModule,
  SelectModule,
  SpinnerComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { AGENT_CLIENTS, AgentClient, AgentClientSetup } from "../../models/agent-client-setup";

/** Where people get a Bitwarden build that includes the agent tool. */
export const BITWARDEN_DOWNLOAD_URL = "https://bitwarden.com/download/";

/** How long the Copy button says "Copied" before it goes back. */
const COPIED_LABEL_MS = 2000;

type AgentSnippet = { agent: AgentClient; text: string };

/** Which Copy control just copied, so only that one says "Copied". */
type CopiedTarget = "snippet" | "path";

/** Where the setup lookup stands; `error` means the main process could not answer. */
type SetupState = { status: "loading" } | { status: "error" } | AgentClientSetup;

/**
 * Shows how to connect an agent to Bitwarden: the command or config block for the chosen agent. Bitwarden never edits the agent's config; the user copies and applies it.
 */
@Component({
  selector: "app-connect-agent-dialog",
  templateUrl: "connect-agent-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    DialogModule,
    FormFieldModule,
    I18nPipe,
    ReactiveFormsModule,
    SelectModule,
    SpinnerComponent,
    TypographyModule,
  ],
})
export class ConnectAgentDialogComponent {
  private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
  private readonly i18nService = inject(I18nService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly copiedTimer: { id?: ReturnType<typeof setTimeout> } = {};

  protected readonly setup = signal<SetupState>({ status: "loading" });

  /** Templates don't narrow `setup()` by `status`, so expose the variant that carries a path. */
  protected readonly located = computed(() => {
    const setup = this.setup();
    return setup.status === "found" || setup.status === "notFound" ? setup : undefined;
  });

  protected readonly agentOptions = AGENT_CLIENTS.map((agent) => ({
    label: agent.nameKey ? this.i18nService.t(agent.nameKey) : (agent.name ?? agent.id),
    value: agent.id,
  }));
  /** Nothing is chosen for the user unless there is only one agent to choose. */
  protected readonly agentControl = new FormControl<string | null>(
    this.agentOptions.length === 1 ? this.agentOptions[0].value : null,
  );
  /** Set for a moment after Copy, so the control can say "Copied" where the user is looking. */
  protected readonly copied = signal<CopiedTarget | undefined>(undefined);
  private readonly agentId = toSignal(this.agentControl.valueChanges, {
    initialValue: this.agentControl.value,
  });

  /** The dialog title states the situation; the problem views say what is wrong. */
  protected readonly titleKey = computed(() => {
    switch (this.setup().status) {
      case "error":
        return "agentAccessLoadFailedTitle";
      case "notFound":
        return "agentAccessFileMissingTitle";
      case "unsupported":
        return "agentAccessMacStoreTitle";
      default:
        return "agentAccessConnectAgent";
    }
  });

  /** Text for the screen reader announcement that goes with the in-place "Copied" label. */
  protected readonly copiedStatusKey = computed(() => {
    switch (this.copied()) {
      case "path":
        return "agentAccessPathCopied";
      default:
        return this.snippet()?.agent.kind === "config"
          ? "agentAccessConfigCopied"
          : "agentAccessCommandCopied";
    }
  });

  protected readonly snippet = computed<AgentSnippet | undefined>(() => {
    const setup = this.setup();
    const agent = AGENT_CLIENTS.find((a) => a.id === this.agentId());
    if (setup.status !== "found" || agent == null) {
      return undefined;
    }
    const text = agent.build(setup);
    return { agent, text };
  });

  static open(dialogService: DialogService) {
    return dialogService.open<void>(ConnectAgentDialogComponent);
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.copiedTimer.id));
    this.agentControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.resetCopied());
    this.focusHeading();
    void this.load();
  }

  protected copy(snippet: AgentSnippet): void {
    // The commands carry only file paths, so clipboard history may keep them.
    this.platformUtilsService.copyToClipboard(snippet.text, { allowHistory: true });
    this.markCopied("snippet");
  }

  protected copyPath(path: string): void {
    this.platformUtilsService.copyToClipboard(path, { allowHistory: true });
    this.markCopied("path");
  }

  private markCopied(target: CopiedTarget): void {
    this.copied.set(target);
    clearTimeout(this.copiedTimer.id);
    this.copiedTimer.id = setTimeout(() => this.copied.set(undefined), COPIED_LABEL_MS);
  }

  /** The copied label belongs to one snippet, so picking another agent resets it. */
  private resetCopied(): void {
    clearTimeout(this.copiedTimer.id);
    this.copied.set(undefined);
  }

  protected openDownload(): void {
    this.platformUtilsService.launchUri(BITWARDEN_DOWNLOAD_URL);
  }

  /** Runs the lookup again after it failed. */
  protected async retry(): Promise<void> {
    this.setup.set({ status: "loading" });
    this.focusHeading();
    await this.load();
  }

  protected async close(): Promise<void> {
    await this.dialogRef.close();
  }

  private async load(): Promise<void> {
    try {
      this.setup.set(await ipc.autofill.agentAccess.clientSetup());
    } catch {
      this.setup.set({ status: "error" });
    }
    // The dialog swaps its spinner for the result, so move focus to the new heading.
    this.focusHeading();
  }

  /** Moves focus to the current heading so keyboard and screen reader users land on it. */
  private focusHeading(): void {
    afterNextRender(
      () => {
        this.elementRef.nativeElement.querySelector<HTMLElement>("[data-view-heading]")?.focus();
      },
      { injector: this.injector },
    );
  }
}
