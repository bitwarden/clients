import { NO_ERRORS_SCHEMA } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { ActivatedRoute } from "@angular/router";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { ProjectListView } from "@bitwarden/bit-sm";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DialogService, ToastService } from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";

import { ProjectsListV2Component } from "./projects-list-v2.component";

class TestProjectsListV2Component extends ProjectsListV2Component {
  testSelect(rows: ProjectListView[]) {
    this.selected.set(rows);
  }

  testHasWriteAccessOnSelected() {
    return this.hasWriteAccessOnSelected();
  }
}

function makeProject(id: string, write = true): ProjectListView {
  const project = new ProjectListView();
  project.id = id;
  project.name = `project-${id}`;
  project.write = write;
  return project;
}

describe("ProjectsListV2Component", () => {
  let component: TestProjectsListV2Component;
  const toastService = mock<ToastService>();

  beforeEach(async () => {
    jest.clearAllMocks();

    await TestBed.configureTestingModule({
      declarations: [TestProjectsListV2Component],
      providers: [
        { provide: I18nService, useValue: mock<I18nService>() },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: ToastService, useValue: toastService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: OrganizationService, useValue: mock<OrganizationService>() },
        { provide: ActivatedRoute, useValue: { params: of({}) } },
        { provide: AccountService, useValue: mock<AccountService>() },
        { provide: LogService, useValue: mock<LogService>() },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideTemplate(TestProjectsListV2Component, "")
      .compileComponents();

    component = TestBed.createComponent(TestProjectsListV2Component).componentInstance;
  });

  it("bulk delete emits the selected projects", () => {
    const a = makeProject("a");
    const b = makeProject("b");
    const emitted: ProjectListView[][] = [];
    component.deleteProjectEvent.subscribe((projects) => emitted.push(projects));
    component.testSelect([a, b]);

    component.bulkDeleteProjects();

    expect(emitted).toEqual([[a, b]]);
  });

  it("bulk delete with nothing selected shows an error toast and emits nothing", () => {
    const emitted: ProjectListView[][] = [];
    component.deleteProjectEvent.subscribe((projects) => emitted.push(projects));

    component.bulkDeleteProjects();

    expect(emitted).toEqual([]);
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "error" }),
    );
  });

  it.each([
    [[true, false], true],
    [[false, false], false],
    [[], false],
  ])("write access on selection %j is %s", (writes, expected) => {
    component.testSelect(writes.map((write, i) => makeProject(`${i}`, write)));

    expect(component.testHasWriteAccessOnSelected()).toBe(expected);
  });
});
