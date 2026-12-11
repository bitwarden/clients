import { ChangeDetectionStrategy, Component } from "@angular/core";
import { Params } from "@angular/router";

import { BitwardenLogo } from "@bitwarden/assets/svg";
import { ButtonModule, CardComponent, IconComponent, SvgModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { BaseAcceptComponent } from "@bitwarden/web-vault/app/common/base.accept.component";

@Component({
  selector: "app-setup-provider",
  templateUrl: "setup-provider.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SvgModule, CardComponent, ButtonModule, IconComponent],
})
export class SetupProviderComponent extends BaseAcceptComponent {
  protected readonly logo = BitwardenLogo;

  readonly requiredParameters = ["providerId", "email", "token"];

  async authedHandler(qParams: Params) {
    // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
    // eslint-disable-next-line @typescript-eslint/no-floating-promises
    this.router.navigate(["/providers/setup"], { queryParams: qParams });
  }

  async unauthedHandler(qParams: Params) {
    // Empty
  }

  async login() {
    await this.router.navigate(["/login"], { queryParams: { email: this.email } });
  }
}
