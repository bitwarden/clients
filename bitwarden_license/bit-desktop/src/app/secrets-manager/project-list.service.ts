import { inject, Injectable } from "@angular/core";
import { catchError, defer, map, Observable, of, startWith } from "rxjs";

import { ProjectListView, ProjectService, ProjectView } from "@bitwarden/bit-sm";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";

export type ProjectListState =
  { status: "loading" } | { status: "loaded"; projects: ProjectListView[] } | { status: "error" };

/**
 * Loads the projects of one organization for the read-only desktop view. Nothing is cached:
 * each subscription fetches from the server.
 */
@Injectable()
export class ProjectListService {
  private readonly projectService = inject(ProjectService);
  private readonly logService = inject(LogService);

  list$(organizationId: OrganizationId): Observable<ProjectListState> {
    return defer(() => this.projectService.getProjects(organizationId)).pipe(
      map((projects): ProjectListState => ({ status: "loaded", projects })),
      catchError(() => {
        this.logFailure();
        return of<ProjectListState>({ status: "error" });
      }),
      startWith<ProjectListState>({ status: "loading" }),
    );
  }

  /** One project, or `undefined` while loading or if it could not be loaded. */
  project$(projectId: string): Observable<ProjectView | undefined> {
    return defer(() => this.projectService.getByProjectId(projectId, true)).pipe(
      catchError(() => {
        this.logFailure();
        return of(undefined);
      }),
      startWith<ProjectView | undefined>(undefined),
    );
  }

  private logFailure() {
    // Deliberately omit the error: it may echo server or decrypted content.
    this.logService.error("Failed to load Secrets Manager projects.");
  }
}
