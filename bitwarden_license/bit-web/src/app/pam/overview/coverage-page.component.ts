import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute } from "@angular/router";
import {
  catchError,
  defer,
  distinctUntilChanged,
  map,
  Observable,
  of,
  startWith,
  switchMap,
} from "rxjs";

import { buildCoverageView, CoverageView, GovernanceSdkService } from "@bitwarden/bit-pam";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { SkeletonComponent, SkeletonTextComponent, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";

import { CoverageTableSkeletonComponent } from "./coverage-table-skeleton.component";
import { CoverageTilesSkeletonComponent } from "./coverage-tiles-skeleton.component";
import { GovernanceCoverageSummaryComponent } from "./governance-coverage-summary.component";

type CoverageState =
  { status: "loading" } | { status: "error" } | { status: "loaded"; view: CoverageView };

/**
 * The Admin Console's Coverage page, labelled "Overview", at `overview`. Reads the governance
 * summary once per organization and renders the tiles and the "Coverage gaps" heading. With no
 * enabled rule, or on any failure (a 403 or 404 included), it renders neither; those states and the
 * table below the heading belong to the table work, which stays a placeholder until then.
 */
@Component({
  selector: "app-pam-coverage-page",
  templateUrl: "./coverage-page.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CoverageTableSkeletonComponent,
    CoverageTilesSkeletonComponent,
    GovernanceCoverageSummaryComponent,
    HeaderModule,
    I18nPipe,
    SkeletonComponent,
    SkeletonTextComponent,
    TypographyModule,
  ],
})
export class CoveragePageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly governanceSdkService = inject(GovernanceSdkService);
  private readonly logService = inject(LogService);

  private readonly organizationId$ = this.route.params.pipe(
    map((params) => params.organizationId as OrganizationId),
    distinctUntilChanged(),
  );

  /**
   * `switchMap`, so a route change abandons a read still in flight and only the latest one lands.
   * The table states (no rules, error) will read this too.
   */
  protected readonly state = toSignal(
    this.organizationId$.pipe(switchMap((organizationId) => this.load(organizationId))),
    { initialValue: { status: "loading" } as CoverageState },
  );

  protected readonly loading = computed(() => this.state().status === "loading");

  protected readonly view = computed(() => {
    const state = this.state();
    return state.status === "loaded" ? state.view : undefined;
  });

  private load(organizationId: OrganizationId): Observable<CoverageState> {
    return defer(() => this.governanceSdkService.getSummary(organizationId)).pipe(
      map((summary): CoverageState => ({ status: "loaded", view: buildCoverageView(summary) })),
      catchError((error: unknown) => {
        this.logService.error(error);
        return of<CoverageState>({ status: "error" });
      }),
      startWith<CoverageState>({ status: "loading" }),
    );
  }
}
