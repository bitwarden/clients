import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormControl, ReactiveFormsModule } from "@angular/forms";
import { ActivatedRoute } from "@angular/router";
import { distinctUntilChanged, map, of, switchMap } from "rxjs";

import { OrganizationId } from "@bitwarden/common/types/guid";
import { SearchModule, SpinnerComponent, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { ProjectListService, ProjectListState } from "./project-list.service";
import { ProjectsListComponent } from "./projects-list.component";

/** Read-only projects of the organization in the route, like the web vault's Projects page. */
@Component({
  selector: "app-projects",
  templateUrl: "./projects.component.html",
  imports: [
    I18nPipe,
    ProjectsListComponent,
    ReactiveFormsModule,
    SearchModule,
    SpinnerComponent,
    TypographyModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProjectsComponent {
  private readonly projectList = inject(ProjectListService);

  protected readonly searchControl = new FormControl("", { nonNullable: true });
  protected readonly search = toSignal(this.searchControl.valueChanges, { initialValue: "" });

  // `:organizationId` belongs to the parent layout route.
  private readonly organizationId$ = inject(ActivatedRoute).parent!.paramMap.pipe(
    map((params) => params.get("organizationId") as OrganizationId | null),
    distinctUntilChanged(),
  );

  protected readonly state = toSignal(
    this.organizationId$.pipe(
      switchMap((id) =>
        id ? this.projectList.list$(id) : of<ProjectListState>({ status: "loading" }),
      ),
    ),
    { initialValue: { status: "loading" } },
  );
}
