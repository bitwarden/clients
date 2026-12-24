import { Component } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { RouterModule } from "@angular/router";
import { catchError, from, map, of } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { ItemModule } from "@bitwarden/components";
import { GeneratorModule } from "@bitwarden/generator-components";

import { CurrentAccountComponent } from "../../../auth/popup/account-switching/current-account.component";
import { BrowserApi } from "../../../platform/browser/browser-api";
import { PopOutComponent } from "../../../platform/popup/components/pop-out.component";
import { PopupHeaderComponent } from "../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../platform/popup/layout/popup-page.component";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "credential-generator",
  templateUrl: "credential-generator.component.html",
  imports: [
    GeneratorModule,
    CurrentAccountComponent,
    JslibModule,
    PopOutComponent,
    PopupHeaderComponent,
    PopupPageComponent,
    RouterModule,
    ItemModule,
  ],
})
export class CredentialGeneratorComponent {
  /**
   * The active tab's URL, used as the website for catch-all "website name" usernames.
   * `undefined` until the tab lookup settles, so the first generation already has it;
   * `null` when the tab has no URL.
   */
  protected readonly activeTabUrl = toSignal(
    from(Promise.resolve(BrowserApi.getTabFromCurrentWindow())).pipe(
      map((tab) => tab?.url ?? null),
      catchError(() => of(null)),
    ),
  );
}
