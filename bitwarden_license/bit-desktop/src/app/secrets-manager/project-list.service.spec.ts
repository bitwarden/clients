import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { lastValueFrom, toArray } from "rxjs";

import { ProjectListView, ProjectService, ProjectView } from "@bitwarden/bit-sm";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";

import { ProjectListService } from "./project-list.service";

describe("ProjectListService", () => {
  const organizationId = "org-1" as OrganizationId;
  const projectService = mock<ProjectService>();
  const logService = mock<LogService>();
  let service: ProjectListService;

  beforeEach(() => {
    jest.resetAllMocks();
    TestBed.configureTestingModule({
      providers: [
        ProjectListService,
        { provide: ProjectService, useValue: projectService },
        { provide: LogService, useValue: logService },
      ],
    });
    service = TestBed.inject(ProjectListService);
  });

  it("emits loading, then the organization's projects", async () => {
    const projects = [Object.assign(new ProjectListView(), { id: "project-1", name: "Synthetic" })];
    projectService.getProjects.mockResolvedValue(projects);

    const states = await lastValueFrom(service.list$(organizationId).pipe(toArray()));

    expect(projectService.getProjects).toHaveBeenCalledWith(organizationId);
    expect(states).toEqual([{ status: "loading" }, { status: "loaded", projects }]);
  });

  it("does not request anything until subscribed", () => {
    service.list$(organizationId);
    service.project$("project-1");
    expect(projectService.getProjects).not.toHaveBeenCalled();
    expect(projectService.getByProjectId).not.toHaveBeenCalled();
  });

  it("emits one project after undefined", async () => {
    const project = Object.assign(new ProjectView(), { id: "project-1", name: "Synthetic" });
    projectService.getByProjectId.mockResolvedValue(project);

    const values = await lastValueFrom(service.project$("project-1").pipe(toArray()));

    expect(projectService.getByProjectId).toHaveBeenCalledWith("project-1", true);
    expect(values).toEqual([undefined, project]);
  });

  it("reports failures without logging the underlying error", async () => {
    const failure = new Error("synthetic-sensitive-detail");
    projectService.getProjects.mockRejectedValue(failure);
    projectService.getByProjectId.mockRejectedValue(failure);

    const states = await lastValueFrom(service.list$(organizationId).pipe(toArray()));
    const project = await lastValueFrom(service.project$("project-1").pipe(toArray()));

    expect(states).toEqual([{ status: "loading" }, { status: "error" }]);
    expect(project).toEqual([undefined, undefined]);
    expect(logService.error).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(logService.error.mock.calls)).not.toContain("synthetic-sensitive-detail");
  });
});
