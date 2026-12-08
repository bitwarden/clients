import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormControl, FormGroup, FormRecord, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";

import { DarkImageSourceDirective } from "@bitwarden/angular/directives/dark-image-source.directive";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import {
  ButtonModule,
  CalloutModule,
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
  IconModule,
  RadioButtonModule,
  SpinnerLockupComponent,
  StatusLockupComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  SshAgentSetupEnvironment,
  SshAgentSetupMode,
  SshAgentSetupPlan,
} from "../../../autofill/models/ssh-agent-setup";
import { DesktopSettingsService } from "../../../platform/services/desktop-settings.service";

import { SshAgentSetupDetailsComponent } from "./ssh-agent-setup-details.component";
import { SshAgentSetupGuidedComponent } from "./ssh-agent-setup-guided.component";
import {
  isConflictStep,
  isSelectedByDefault,
  isToggleableStep,
  SshAgentSetupPreviewComponent,
} from "./ssh-agent-setup-preview.component";
import {
  SSH_AGENT_HELP_URL,
  SshAgentAttention,
  SshAgentRetryTarget,
  toAgentAttention,
  toApplyAttention,
  toApplyFailedAttention,
  toBlockedAttention,
  toCheckFailedAttention,
  toLoadFailedAttention,
  toVerifyAttention,
} from "./ssh-agent-setup-text";
import { SshAgentSetupClient } from "./ssh-agent-setup.client";

export const SshAgentSetupStartAt = Object.freeze({
  Connect: "connect",
  /** Open straight on the review, for example from "Switch to Bitwarden" in Settings. */
  Review: "review",
  Verify: "verify",
} as const);
export type SshAgentSetupStartAt = (typeof SshAgentSetupStartAt)[keyof typeof SshAgentSetupStartAt];

function loadTargetFor(startAt: SshAgentSetupStartAt | undefined): SshAgentRetryTarget {
  switch (startAt) {
    case SshAgentSetupStartAt.Verify:
      return "verify";
    case SshAgentSetupStartAt.Review:
      return "choose";
    default:
      return "intro";
  }
}

export interface SshAgentSetupDialogData {
  /**
   * Where to open. Connect, the default, starts at the intro. Review skips the intro for a setup
   * that is already under way or needs attention. Verify opens on the check, for example from
   * "Check again" in Settings.
   */
  startAt?: SshAgentSetupStartAt;
}

/** Which SSH agent the user wants when another one is already set up. */
export const SshAgentChoice = Object.freeze({
  Bitwarden: "bitwarden",
  Current: "current",
} as const);
export type SshAgentChoice = (typeof SshAgentChoice)[keyof typeof SshAgentChoice];

export const SshAgentSetupView = Object.freeze({
  Intro: "intro",
  /** Loading, applying and checking share one view. */
  Working: "working",
  Choose: "choose",
  Guided: "guided",
  Success: "success",
  /** Every problem, whatever the cause. The specifics are in its technical details. */
  Attention: "attention",
} as const);
export type SshAgentSetupView = (typeof SshAgentSetupView)[keyof typeof SshAgentSetupView];

/**
 * Guided, consented, verified and reversible SSH agent setup, as views that replace each other in
 * one dialog: an intro, one review screen (what will change, with the exact lines on request) or
 * the commands to run on devices where the user sets up themselves, progress, and one result:
 * success, or "needs attention" for every problem. Nothing is changed until the user selects Set up.
 */
@Component({
  selector: "app-ssh-agent-setup-dialog",
  templateUrl: "ssh-agent-setup-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    CalloutModule,
    DarkImageSourceDirective,
    DialogModule,
    I18nPipe,
    IconModule,
    RadioButtonModule,
    ReactiveFormsModule,
    SpinnerLockupComponent,
    SshAgentSetupDetailsComponent,
    SshAgentSetupGuidedComponent,
    SshAgentSetupPreviewComponent,
    StatusLockupComponent,
    TypographyModule,
  ],
})
export class SshAgentSetupDialogComponent {
  private readonly client = inject(SshAgentSetupClient);
  private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
  private readonly data = inject<SshAgentSetupDialogData | null>(DIALOG_DATA, { optional: true });
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly i18nService = inject(I18nService);
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly View = SshAgentSetupView;
  /** Relative to the renderer document, like the new experience dialog images. */
  protected readonly introLightImgSrc = "images/ssh-agent-setup/ssh-agent-intro.light.png";
  protected readonly introDarkImgSrc = "images/ssh-agent-setup/ssh-agent-intro.dark.png";

  private readonly loadTarget = signal<SshAgentRetryTarget>(loadTargetFor(this.data?.startAt));

  protected readonly view = signal<SshAgentSetupView>(SshAgentSetupView.Working);
  protected readonly environment = signal<SshAgentSetupEnvironment | null>(null);
  protected readonly plan = signal<SshAgentSetupPlan | null>(null);
  protected readonly attention = signal<SshAgentAttention | null>(null);
  /** Bitwarden is relaunching, so the restart button waits. */
  protected readonly restarting = signal(false);
  /** The app could not relaunch itself, so the user has to quit and open it again. */
  protected readonly restartFailed = signal(false);
  /** A restart is offered: it fixes this problem and the app can relaunch itself. */
  protected readonly showRestart = computed(
    () => this.attention()?.offerRestart === true && !this.restartFailed(),
  );
  /** The restart is the one primary button, because the body tells the user to restart. */
  protected readonly restartIsPrimary = computed(
    () => this.showRestart() && this.attention()?.primaryAction === "restart",
  );

  /**
   * Shown when another SSH agent is already set up. Bitwarden is the default, which selects the
   * conflicting steps along with the safe ones.
   */
  protected readonly choiceForm = new FormGroup({
    agent: new FormControl<SshAgentChoice>(SshAgentChoice.Bitwarden, { nonNullable: true }),
  });
  protected readonly choice = signal<SshAgentChoice>(SshAgentChoice.Bitwarden);
  protected readonly Choice = SshAgentChoice;

  /** One control per step the user can choose, keyed by step id. Driven by the choice above. */
  protected readonly selection = new FormRecord<FormControl<boolean>>({});
  private readonly selectionValue = signal<Record<string, boolean>>({});
  protected readonly selectedStepIds = computed(() =>
    Object.entries(this.selectionValue())
      .filter(([, selected]) => selected)
      .map(([id]) => id),
  );

  private readonly toggleableSteps = computed(() =>
    (this.plan()?.steps ?? []).filter((step) => isToggleableStep(step)),
  );
  private readonly conflictSteps = computed(() =>
    this.toggleableSteps().filter((step) => isConflictStep(step)),
  );

  /** Another SSH agent is set up, so the user chooses which one to use. */
  protected readonly hasConflict = computed(() => this.conflictSteps().length > 0);

  /**
   * Fills the "$AGENT$" in the choice. Names the other agent when exactly one is known, so the
   * choice never points at the wrong one.
   */
  protected readonly otherAgentName = computed(() => {
    const otherAgents = this.environment()?.otherAgents ?? [];
    return otherAgents.length === 1
      ? otherAgents[0]
      : this.i18nService.t("sshAgentSetupYourCurrentAgent");
  });

  /**
   * Bitwarden still changes a file that has no other agent in it, even when the current agent is
   * kept, so the hint under "Keep" can't say that no files change.
   */
  protected readonly otherFilesChange = computed(() => {
    const conflictIds = new Set(this.conflictSteps().map((step) => step.id));
    return this.selectedStepIds().some((id) => !conflictIds.has(id));
  });

  /** Nothing is selected, so the primary button closes instead of applying. */
  protected readonly nothingToChange = computed(() => this.selectedStepIds().length === 0);

  static open(dialogService: DialogService, data: SshAgentSetupDialogData = {}) {
    return dialogService.open<void, SshAgentSetupDialogData>(SshAgentSetupDialogComponent, {
      data,
    });
  }

  constructor() {
    this.selection.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.selectionValue.set(this.selection.getRawValue()));
    this.choiceForm.controls.agent.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((choice) => this.onChoiceChange(choice));
    void this.load();
  }

  /** Reads the environment and the plan fresh, then goes where the flow was headed. */
  protected async load(): Promise<void> {
    this.goTo(SshAgentSetupView.Working);
    try {
      const [environment, plan] = await Promise.all([
        this.client.getEnvironment(),
        this.client.getPlan(),
      ]);
      this.environment.set(environment);
      this.setPlan(plan);
    } catch {
      this.showAttention(toLoadFailedAttention(this.loadTarget()));
      return;
    }

    switch (this.loadTarget()) {
      case "verify":
        await this.runVerify();
        break;
      case "choose":
        this.goToReview();
        break;
      case "intro":
        this.goTo(SshAgentSetupView.Intro);
        break;
    }
  }

  /**
   * Leaves the intro. The environment was read when the dialog opened, so it is read again first:
   * the agent may have been switched off and on since, and may still be starting. Nothing is
   * changed until the user consents on the next view.
   */
  protected async startSetup(): Promise<void> {
    this.goTo(SshAgentSetupView.Working);
    await this.startAgentIfEnabled();
    try {
      this.environment.set(await this.client.getEnvironment());
    } catch {
      // Keep what was read when the dialog opened.
    }
    this.goToReview();
  }

  /**
   * "Try again" starts over at the step the problem came from, with fresh files. When the problem
   * is that the agent isn't running, it starts the agent first, because reading the environment
   * again can't make it run.
   */
  protected async retry(): Promise<void> {
    const attention = this.attention();
    if (attention != null) {
      this.loadTarget.set(attention.retryTarget);
    }
    if (attention?.startAgentOnRetry) {
      this.goTo(SshAgentSetupView.Working);
      await this.startAgentIfEnabled();
    }
    await this.load();
  }

  /**
   * Starts the SSH agent when the Enable switch is on and the agent isn't running, through the
   * same restart the main process offers the setup. It does nothing when the switch is off, so
   * setup never turns the agent on by itself. A failed start shows up in the environment.
   */
  private async startAgentIfEnabled(): Promise<void> {
    try {
      if (!(await firstValueFrom(this.desktopSettingsService.sshAgentEnabled$))) {
        return;
      }
      const environment = await this.client.getEnvironment();
      if (!environment.agentRunning) {
        await this.client.restartAgent();
      }
    } catch {
      // The environment read that follows reports what state the agent is in.
    }
  }

  /**
   * Relaunches the app, which starts the SSH agent again. On success the app exits, so nothing
   * follows. It resolves false when the app can't relaunch itself, as on the Mac App Store.
   */
  protected async restartApp(): Promise<void> {
    this.restarting.set(true);
    this.restartFailed.set(false);
    let restarted = false;
    try {
      restarted = await this.client.restartApp();
    } catch {
      restarted = false;
    }
    if (!restarted) {
      this.restarting.set(false);
      this.restartFailed.set(true);
    }
  }

  protected async apply(): Promise<void> {
    const plan = this.plan();
    if (plan == null || this.view() !== SshAgentSetupView.Choose) {
      return;
    }
    const stepIds = this.selectedStepIds();
    if (stepIds.length === 0) {
      return;
    }

    this.goTo(SshAgentSetupView.Working);
    try {
      const results = await this.client.apply(plan.planId, stepIds);
      const displayPaths = new Map(plan.steps.map((step) => [step.id, step.displayPath]));
      const attention = toApplyAttention(results, displayPaths);
      if (attention != null) {
        this.showAttention(attention);
        return;
      }
    } catch {
      this.showAttention(toApplyFailedAttention());
      return;
    }
    await this.runVerify();
  }

  /** The primary button on the review view: apply, or close when there is nothing to apply. */
  protected async primary(): Promise<void> {
    if (this.nothingToChange()) {
      await this.close();
    } else {
      await this.apply();
    }
  }

  /** The user ran the commands themselves, so check the result. */
  protected async confirmGuided(): Promise<void> {
    await this.runVerify();
  }

  protected async runVerify(): Promise<void> {
    this.goTo(SshAgentSetupView.Working);
    let attention: SshAgentAttention | null;
    try {
      const result = await this.client.verify();
      const environment = this.environment();
      attention =
        environment == null ? toCheckFailedAttention() : toVerifyAttention(result, environment);
    } catch {
      attention = toCheckFailedAttention();
    }
    if (attention == null) {
      this.goTo(SshAgentSetupView.Success);
    } else {
      this.showAttention(attention);
    }
  }

  protected openHelp(): void {
    this.platformUtilsService.launchUri(SSH_AGENT_HELP_URL);
  }

  protected async close(): Promise<void> {
    await this.dialogRef.close();
  }

  /** Bitwarden selects the conflicting steps with the safe ones; keeping the current agent clears them. */
  private onChoiceChange(choice: SshAgentChoice): void {
    this.choice.set(choice);
    for (const step of this.conflictSteps()) {
      this.selection.controls[step.id]?.setValue(choice === SshAgentChoice.Bitwarden);
    }
  }

  /**
   * Goes to the review of the changes, or to the commands on devices that are set up by hand. The
   * agent has to be running first, and a file Bitwarden won't change is a problem when there is
   * nothing else it can change.
   */
  private goToReview(): void {
    const environment = this.environment();
    const plan = this.plan();
    if (environment == null || plan == null) {
      return;
    }
    const guided = environment.mode === SshAgentSetupMode.Guided;
    const attention =
      toAgentAttention(environment) ??
      (guided || this.toggleableSteps().length > 0 ? null : toBlockedAttention(plan.steps));
    if (attention != null) {
      this.showAttention(attention);
    } else {
      this.goTo(guided ? SshAgentSetupView.Guided : SshAgentSetupView.Choose);
    }
  }

  private showAttention(attention: SshAgentAttention): void {
    this.attention.set(attention);
    this.restarting.set(false);
    this.restartFailed.set(false);
    this.goTo(SshAgentSetupView.Attention);
  }

  /** Shows a view and moves focus to its heading so keyboard and screen reader users land on it. */
  private goTo(view: SshAgentSetupView): void {
    this.view.set(view);
    afterNextRender(
      () => {
        this.elementRef.nativeElement.querySelector<HTMLElement>("[data-view-heading]")?.focus();
      },
      { injector: this.injector },
    );
  }

  private setPlan(plan: SshAgentSetupPlan): void {
    for (const id of Object.keys(this.selection.controls)) {
      this.selection.removeControl(id, { emitEvent: false });
    }
    for (const step of plan.steps) {
      if (isToggleableStep(step)) {
        this.selection.addControl(
          step.id,
          new FormControl(
            isConflictStep(step)
              ? this.choice() === SshAgentChoice.Bitwarden
              : isSelectedByDefault(step),
            { nonNullable: true },
          ),
          { emitEvent: false },
        );
      }
    }
    this.selectionValue.set(this.selection.getRawValue());
    this.plan.set(plan);
  }
}
