import { ChangeDetectionStrategy, Component } from "@angular/core";

import { SkeletonComponent, SkeletonTextComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";

import { CoverageTableSkeletonComponent } from "./coverage-table-skeleton.component";
import { CoverageTilesSkeletonComponent } from "./coverage-tiles-skeleton.component";

/**
 * The Admin Console's Coverage page, labelled "Overview", at `overview`. Renders only its loading
 * skeleton for now: the placeholders are hidden from assistive technology, and a status message
 * announces the load instead.
 */
@Component({
  selector: "app-pam-coverage-page",
  templateUrl: "./coverage-page.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CoverageTableSkeletonComponent,
    CoverageTilesSkeletonComponent,
    HeaderModule,
    I18nPipe,
    SkeletonComponent,
    SkeletonTextComponent,
  ],
})
export class CoveragePageComponent {}
