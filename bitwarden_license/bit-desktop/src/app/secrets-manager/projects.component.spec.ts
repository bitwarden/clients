import { TestBed } from "@angular/core/testing";
import { FormControl } from "@angular/forms";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { ProjectListView } from "@bitwarden/bit-sm";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { OrganizationId } from "@bitwarden/common/types/guid";

import { ProjectListService, ProjectListState } from "./project-list.service";
import { ProjectsComponent } from "./projects.component";

function project(name: string, decryptionError = false) {
  return Object.assign(new ProjectListView(), {
    id: `p-${name}`,
    name,
    revisionDate: "2026-01-01T00:00:00Z",
    decryptionError,
  });
}

describe("ProjectsComponent", () => {
  let harness: RouterTestingHarness;
  let component: ProjectsComponent;
  const projectList = mock<ProjectListService>();
  const listsByOrganization: Record<string, ProjectListState> = {};

  const root = () => harness.routeNativeElement as HTMLElement;
  const search = () => component["searchControl"] as FormControl<string>;

  async function open(organizationId: string) {
    component = await harness.navigateByUrl(`/${organizationId}/projects`, ProjectsComponent);
    harness.detectChanges();
  }

  beforeEach(async () => {
    listsByOrganization["org-a"] = {
      status: "loaded",
      projects: [project("Payments"), project("Staging"), project("[undecryptable]", true)],
    };
    projectList.list$
      .mockReset()
      .mockImplementation((id: OrganizationId) => of(listsByOrganization[id]));

    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: ":organizationId",
            children: [{ path: "projects", component: ProjectsComponent }],
          },
        ]),
        provideNoopAnimations(),
        { provide: ProjectListService, useValue: projectList },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  it("lists the organization's projects, each linking to its secrets", async () => {
    await open("org-a");

    expect(projectList.list$).toHaveBeenCalledWith("org-a");
    const links = Array.from(root().querySelectorAll<HTMLAnchorElement>("a[bitLink]"));
    expect(links.map((link) => [link.textContent?.trim(), link.getAttribute("href")])).toEqual([
      ["Payments", "/org-a/projects/p-Payments"],
      ["Staging", "/org-a/projects/p-Staging"],
    ]);
    expect(root().textContent).toContain("[undecryptable]");
  });

  it("filters by project name", async () => {
    await open("org-a");

    search().setValue("STAG");
    harness.detectChanges();
    expect(root().textContent).toContain("Staging");
    expect(root().textContent).not.toContain("Payments");

    search().setValue("nothing-matches");
    harness.detectChanges();
    expect(root().textContent).toContain("projectsNoItemsTitle");
  });

  it("shows loading and error states", async () => {
    listsByOrganization["org-a"] = { status: "loading" };
    await open("org-a");
    expect(root().querySelector("bit-spinner")).not.toBeNull();

    listsByOrganization["org-b"] = { status: "error" };
    await open("org-b");
    expect(root().querySelector('[role="alert"]')?.textContent).toContain("errorOccurred");
  });
});
