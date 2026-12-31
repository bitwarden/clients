import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { provideRouter, RouterOutlet, withHashLocation } from "@angular/router";
import { applicationConfig, Decorator, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { NEVER, Observable, of } from "rxjs";

import { ProjectListView } from "@bitwarden/bit-sm";
import { STORY_NOW } from "@bitwarden/storybook";

import { ProjectListService, ProjectListState } from "./project-list.service";
import { ProjectsComponent } from "./projects.component";

function project(name: string) {
  return Object.assign(new ProjectListView(), {
    id: `project-${name.toLowerCase().replace(/ /g, "-")}`,
    name,
    revisionDate: STORY_NOW.toISOString(),
  });
}

const loaded: ProjectListState = {
  status: "loaded",
  projects: [project("Example service"), project("Staging")],
};

/** Routes for real, so `:organizationId` and the rows' relative project links resolve. */
function withList(list$: Observable<ProjectListState>): Decorator[] {
  return [
    (story) => {
      window.location.hash = "#/org-example/projects";
      return story();
    },
    applicationConfig({
      providers: [
        provideRouter(
          [
            {
              path: ":organizationId",
              children: [{ path: "projects", component: ProjectsComponent }],
            },
          ],
          withHashLocation(),
        ),
        { provide: ProjectListService, useValue: { list$: () => list$ } },
      ],
    }),
  ];
}

export default {
  title: "Desktop/Secrets Manager/Projects Page",
  component: ProjectsComponent,
  decorators: [
    moduleMetadata({ imports: [RouterOutlet] }),
    applicationConfig({ providers: [provideNoopAnimations()] }),
  ],
  render: () => ({ template: "<router-outlet></router-outlet>" }),
} as Meta<ProjectsComponent>;

type Story = StoryObj<ProjectsComponent>;

export const Default: Story = { decorators: withList(of(loaded)) };

export const Loading: Story = { decorators: withList(NEVER) };

export const LoadFailed: Story = {
  decorators: withList(of<ProjectListState>({ status: "error" })),
};
