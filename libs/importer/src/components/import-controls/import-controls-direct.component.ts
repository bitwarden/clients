import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
} from "@angular/core";
import { FormGroup } from "@angular/forms";

import { BitSvg } from "@bitwarden/assets/svg";
import { BadgeModule, IconTileComponent, SvgModule, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { UpgradeImportType } from "../../models";

import { KeeperInlineAuthUi } from "./direct/keeper/keeper-inline-auth-ui";
import { LastPassInlineAuthUi } from "./direct/lastpass/lastpass-inline-auth-ui";
import { OnePasswordInlineAuthUi } from "./direct/onepassword/onepassword-inline-auth-ui";
import { ImportControlsKeeperCredentialsComponent } from "./import-controls-keeper-credentials.component";
import { ImportControlsKeeperLoginComponent } from "./import-controls-keeper-login.component";
import { ImportControlsLastPassCredentialsComponent } from "./import-controls-lastpass-credentials.component";
import { ImportControlsLastPassLoginComponent } from "./import-controls-lastpass-login.component";
import { ImportControlsOnePasswordCredentialsComponent } from "./import-controls-onepassword-credentials.component";
import { ImportControlsOnePasswordLoginComponent } from "./import-controls-onepassword-login.component";

/** The current phase of a direct importer flow */
export type DirectStep = "intro" | "credentials";

@Component({
  selector: "importer-controls-direct",
  templateUrl: "./import-controls-direct.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BadgeModule,
    I18nPipe,
    IconTileComponent,
    ImportControlsKeeperCredentialsComponent,
    ImportControlsKeeperLoginComponent,
    ImportControlsLastPassCredentialsComponent,
    ImportControlsLastPassLoginComponent,
    ImportControlsOnePasswordCredentialsComponent,
    ImportControlsOnePasswordLoginComponent,
    SvgModule,
    TypographyModule,
  ],
  host: { class: "tw-contents" },
})
export class ImportControlsDirectComponent {
  /** The parent's form, passed to the vendor's credential fields. */
  readonly form = input.required<FormGroup>();
  readonly step = input.required<DirectStep>();
  readonly importType = input.required<UpgradeImportType>();
  readonly isLastPass = input.required<boolean>();
  readonly vendorName = input.required<string>();
  readonly vendorIcon = input<BitSvg>();

  /** The Keeper login prompt currently showing in place of the credential fields. */
  private readonly keeperUi = inject(KeeperInlineAuthUi);
  protected readonly keeperStage = this.keeperUi.stage;
  protected readonly keeperScreen = this.keeperUi.screen;

  /** The LastPass login prompt currently showing in place of the credential fields. */
  private readonly lastPassUi = inject(LastPassInlineAuthUi);
  protected readonly lastPassStage = this.lastPassUi.stage;
  protected readonly lastPassScreen = this.lastPassUi.screen;

  /** The 1Password login prompt currently showing in place of the account fields. */
  private readonly onePasswordUi = inject(OnePasswordInlineAuthUi);
  protected readonly onePasswordStage = this.onePasswordUi.stage;
  protected readonly onePasswordScreen = this.onePasswordUi.screen;

  /** The card header's subtitle for the screen showing; null keeps the default one. */
  protected readonly subtitleKey = computed(() => {
    switch (this.importType()) {
      case "lastpasscsv":
        return this.lastPassUi.subtitleKey();
      case "1password":
        return this.onePasswordUi.subtitleKey();
      default:
        return this.keeperUi.subtitleKey();
    }
  });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private emailFieldSelector(): string {
    switch (this.importType()) {
      case "lastpasscsv":
        return "#importer-controls_input_lastpass-email";
      case "1password":
        return "#importer-controls_input_onepassword-email";
      default:
        return "#importer-controls_input_keeper-email";
    }
  }

  constructor() {
    // Back on the form after a login ends (a failure, or leaving): put focus on the Email field.
    let loginWasShowing = false;
    afterRenderEffect(() => {
      const loginShowing =
        this.keeperStage().kind !== "idle" ||
        this.lastPassStage().kind !== "idle" ||
        this.onePasswordStage().kind !== "idle";
      if (loginWasShowing && !loginShowing) {
        const emailId = this.emailFieldSelector();
        this.host.nativeElement.querySelector<HTMLElement>(emailId)?.focus();
      }
      loginWasShowing = loginShowing;
    });
  }
}
