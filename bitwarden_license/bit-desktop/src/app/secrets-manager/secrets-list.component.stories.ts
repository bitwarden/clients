import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { applicationConfig, Meta, StoryObj } from "@storybook/angular";
import { userEvent, within } from "storybook/test";

import { SecretListView, SecretProjectView } from "@bitwarden/bit-sm";
import { STORY_NOW } from "@bitwarden/storybook";

import { SecretsListComponent } from "./secrets-list.component";

const DAY = 24 * 60 * 60 * 1000;

function project(name: string, decryptionError = false) {
  return Object.assign(new SecretProjectView(), { id: `project-${name}`, name, decryptionError });
}

function secret(name: string, daysAgo: number, projects: SecretProjectView[]) {
  return Object.assign(new SecretListView(), {
    id: `secret-${name}`,
    name,
    revisionDate: new Date(STORY_NOW.getTime() - daysAgo * DAY).toISOString(),
    projects,
  });
}

const secrets = [
  secret("EXAMPLE_API_TOKEN", 1, [project("Example service")]),
  secret("SAMPLE_DATABASE_URL", 7, [project("Example service"), project("Staging")]),
  secret("PLACEHOLDER_SIGNING_KEY", 30, []),
  secret("DEMO_WEBHOOK_SECRET", 90, [project("[error: cannot decrypt]", true)]),
];

export default {
  title: "Desktop/Secrets Manager/Secrets List",
  component: SecretsListComponent,
  decorators: [applicationConfig({ providers: [provideNoopAnimations()] })],
  args: { secrets },
} as Meta<SecretsListComponent>;

type Story = StoryObj<SecretsListComponent>;

/** Secrets with one or more projects, no project, and an undecryptable project name. */
export const Default: Story = {};

/** Search narrows rows by secret or project name. */
export const Filtered: Story = { args: { search: "staging" } };

export const Empty: Story = { args: { secrets: [] } };

/** Row actions: view the secret, or copy its name, value or UUID. */
export const RowMenuOpen: Story = {
  play: async ({ canvasElement }) => {
    const [firstRowOptions] = within(canvasElement).getAllByRole("button", { name: "Options" });
    await userEvent.click(firstRowOptions);
  },
};
