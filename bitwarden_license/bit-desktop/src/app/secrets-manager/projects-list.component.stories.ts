import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { provideRouter, withHashLocation } from "@angular/router";
import { applicationConfig, Meta, StoryObj } from "@storybook/angular";

import { ProjectListView } from "@bitwarden/bit-sm";
import { STORY_NOW } from "@bitwarden/storybook";

import { ProjectsListComponent } from "./projects-list.component";

const DAY = 24 * 60 * 60 * 1000;

function project(name: string, daysAgo: number, decryptionError = false) {
  return Object.assign(new ProjectListView(), {
    id: `project-${daysAgo}`,
    name,
    revisionDate: new Date(STORY_NOW.getTime() - daysAgo * DAY).toISOString(),
    decryptionError,
  });
}

const projects = [
  project("Example service", 2),
  project("Staging", 14),
  project("Sample mobile app", 45),
  project("[error: cannot decrypt]", 120, true),
];

export default {
  title: "Desktop/Secrets Manager/Projects List",
  component: ProjectsListComponent,
  decorators: [
    applicationConfig({
      providers: [provideNoopAnimations(), provideRouter([], withHashLocation())],
    }),
  ],
  args: { projects },
} as Meta<ProjectsListComponent>;

type Story = StoryObj<ProjectsListComponent>;

/** Each name links to the project's secrets; an undecryptable name is shown as a warning. */
export const Default: Story = {};

/** Search narrows rows by project name. */
export const Filtered: Story = { args: { search: "stag" } };

export const Empty: Story = { args: { projects: [] } };
