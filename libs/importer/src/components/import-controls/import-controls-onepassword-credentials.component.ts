import { ChangeDetectionStrategy, Component, inject, input } from "@angular/core";
import { FormGroup, ReactiveFormsModule } from "@angular/forms";

import { InputVerbatimDirective } from "@bitwarden/angular/directives/input-verbatim.directive";
import { AutofocusDirective, FormFieldModule, SelectModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { onePasswordSignInDomains } from "../onepassword/onepassword-sign-in-domains";
import { OnePasswordSsoBrowser } from "../onepassword/onepassword-sso-browser";

@Component({
  selector: "importer-controls-onepassword-credentials",
  templateUrl: "./import-controls-onepassword-credentials.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AutofocusDirective,
    FormFieldModule,
    I18nPipe,
    InputVerbatimDirective,
    ReactiveFormsModule,
    SelectModule,
  ],
  host: { class: "tw-contents" },
})
export class ImportControlsOnePasswordCredentialsComponent {
  /** The parent's form; uses the onePasswordEmail, onePasswordSignInAddress and onePasswordDomain
   *  controls. */
  readonly form = input.required<FormGroup>();

  protected readonly domains = onePasswordSignInDomains;

  /** Without single sign-on, the hint also says that only the password is supported. */
  protected readonly emailHintKey = inject(OnePasswordSsoBrowser).supported
    ? "onePasswordEmailHint"
    : "onePasswordEmailHintPasswordLoginOnly";
}
