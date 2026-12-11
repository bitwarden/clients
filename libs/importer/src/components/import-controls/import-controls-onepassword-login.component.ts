import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
} from "@angular/core";
import {
  FormBuilder,
  FormControl,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from "@angular/forms";

import { InputStripSpacesDirective } from "@bitwarden/angular/directives/input-strip-spaces.directive";
import { InputVerbatimDirective } from "@bitwarden/angular/directives/input-verbatim.directive";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  FormFieldModule,
  IconButtonModule,
  SpinnerComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { requiredWithMessage, secretKeyWithMessage } from "../onepassword/onepassword-validators";

import {
  OnePasswordInlineAuthUi,
  OnePasswordInlineScreen,
} from "./direct/onepassword/onepassword-inline-auth-ui";

function setEnabled(control: FormControl<unknown>, enabled: boolean): void {
  if (enabled && control.disabled) {
    control.enable();
  } else if (!enabled && control.enabled) {
    control.disable();
  }
}

/** Renders one 1Password login prompt in the import card and owns the form behind it. The parent's
 *  Continue button answers the prompt through `OnePasswordInlineAuthUi.answer()`. */
@Component({
  selector: "importer-controls-onepassword-login",
  templateUrl: "./import-controls-onepassword-login.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormFieldModule,
    I18nPipe,
    IconButtonModule,
    InputStripSpacesDirective,
    InputVerbatimDirective,
    ReactiveFormsModule,
    SpinnerComponent,
    TypographyModule,
  ],
  // Inert while a request is in flight, so the fields can't be edited or resubmitted.
  host: { class: "tw-contents", "[attr.inert]": "busy() ? '' : null" },
})
export class ImportControlsOnePasswordLoginComponent {
  readonly stage = input.required<OnePasswordInlineScreen>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly ui = inject(OnePasswordInlineAuthUi);
  protected readonly busy = this.ui.busy;
  private readonly i18nService = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);

  /** The message 1Password's refusal of the previous value shows on its field. A validator rather
   *  than `setErrors`, because re-creating the input re-runs validation and wipes manual errors. */
  private readonly secretKeyRejection = signal<string | undefined>(undefined);
  private readonly codeRejection = signal<string | undefined>(undefined);

  private readonly secretKeyRejectionValidator: ValidatorFn = (control) => {
    const message = untracked(this.secretKeyRejection);
    return message != null && control.pristine ? { secretKeyRejected: { message } } : null;
  };

  private readonly codeValidator: ValidatorFn = (control) => {
    const message = untracked(this.codeRejection);
    if (message != null && control.pristine) {
      return { codeRejected: { message } };
    }
    return (control.value ?? "").trim().length > 0
      ? null
      : { codeRequired: { message: this.i18nService.t("verificationCodeRequired") } };
  };

  // Custom validators first so their messages win; Validators.required kept so the asterisk renders.
  protected readonly form = inject(FormBuilder).group({
    onePasswordSecretKey: [
      { value: "", disabled: true },
      [
        requiredWithMessage(this.i18nService.t("secretKeyIsRequired")),
        Validators.required,
        secretKeyWithMessage(this.i18nService.t("enterValidSecretKey")),
        this.secretKeyRejectionValidator,
      ],
    ],
    onePasswordPassword: [
      { value: "", disabled: true },
      [requiredWithMessage(this.i18nService.t("passwordIsRequired")), Validators.required],
    ],
    onePasswordCode: [{ value: "", disabled: true }, [this.codeValidator, Validators.required]],
  });

  constructor() {
    this.ui.registerAnswerer(() => this.answer());
    this.destroyRef.onDestroy(() => this.ui.registerAnswerer(undefined));

    effect(() => {
      const stage = this.stage();
      const controls = this.form.controls;
      const code = stage.kind === "code" || stage.kind === "ssoCode";
      const held = stage.kind === "ssoCode" && stage.held === true;

      setEnabled(controls.onePasswordSecretKey, stage.kind === "credentials");
      setEnabled(controls.onePasswordPassword, stage.kind === "credentials");
      setEnabled(controls.onePasswordCode, code && !held);

      // A refused Secret Key stays in its field and is marked; the password is always cleared. A
      // refused code stays so the user can see what they entered.
      const secretKeyMessage = stage.kind === "credentials" ? stage.rejection?.message : undefined;
      const codeWasRejected = code && stage.previousCodeRejected;
      this.secretKeyRejection.set(secretKeyMessage);
      this.codeRejection.set(
        codeWasRejected
          ? this.i18nService.t(
              stage.kind === "ssoCode"
                ? "onePasswordSsoCodeDidNotWork"
                : "enterValidVerificationCode",
            )
          : undefined,
      );

      controls.onePasswordSecretKey.reset(stage.kind === "credentials" ? stage.secretKey : "");
      controls.onePasswordPassword.reset("");
      if (secretKeyMessage != null) {
        controls.onePasswordSecretKey.markAsTouched();
      }
      if (codeWasRejected) {
        controls.onePasswordCode.markAsPristine();
        controls.onePasswordCode.markAsTouched();
        controls.onePasswordCode.updateValueAndValidity();
      } else if (!held) {
        // A held code stays in its disabled field, so the user can see what is waiting to be sent.
        controls.onePasswordCode.reset("");
      }
    });

    // The Secret Key and password have been handed over, so they aren't left in the form while the
    // request runs. Disabled controls don't validate, so the cleared fields show no error.
    effect(() => {
      const controls = this.form.controls;
      const busy = this.busy();
      const stage = untracked(this.stage);
      if (busy) {
        controls.onePasswordSecretKey.reset("");
        controls.onePasswordPassword.reset("");
      }
      setEnabled(controls.onePasswordSecretKey, !busy && stage.kind === "credentials");
      setEnabled(controls.onePasswordPassword, !busy && stage.kind === "credentials");
      setEnabled(
        controls.onePasswordCode,
        !busy && (stage.kind === "code" || (stage.kind === "ssoCode" && stage.held !== true)),
      );
    });

    // The card has to move focus itself, or it is left on a Continue button that has just been
    // disabled.
    afterRenderEffect(() => {
      this.stage();
      this.host.nativeElement
        .querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled]), [role="status"]')
        ?.focus();
    });
  }

  /** Answers the prompt that is showing from its fields. An invalid field is only marked. */
  private answer(): void {
    const controls = this.form.controls;
    switch (this.stage().kind) {
      case "credentials":
        if (controls.onePasswordSecretKey.invalid || controls.onePasswordPassword.invalid) {
          controls.onePasswordSecretKey.markAsTouched();
          controls.onePasswordPassword.markAsTouched();
          return;
        }
        this.ui.submitCredentials({
          secretKey: controls.onePasswordSecretKey.value ?? "",
          password: controls.onePasswordPassword.value ?? "",
        });
        break;
      case "code":
      case "ssoCode":
        if (controls.onePasswordCode.invalid) {
          controls.onePasswordCode.markAsTouched();
          return;
        }
        this.ui.submitCode((controls.onePasswordCode.value ?? "").trim());
        break;
    }
  }
}
