import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { ActivatedRoute, convertToParamMap } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { NEVER, Observable, of } from "rxjs";

import { SecretListView, SecretProjectView } from "@bitwarden/bit-sm";
import { STORY_NOW } from "@bitwarden/storybook";

import { SecretListService, SecretListState } from "./secret-list.service";
import { SecretsComponent } from "./secrets.component";

function secret(name: string, projectName?: string) {
  return Object.assign(new SecretListView(), {
    id: `secret-${name}`,
    name,
    revisionDate: STORY_NOW.toISOString(),
    projects: projectName
      ? [
          Object.assign(new SecretProjectView(), {
            id: `project-${projectName}`,
            name: projectName,
          }),
        ]
      : [],
  });
}

const loaded: SecretListState = {
  status: "loaded",
  secrets: [secret("EXAMPLE_API_TOKEN", "Example service"), secret("SAMPLE_DATABASE_URL")],
};

function withList(list$: Observable<SecretListState>) {
  return [
    moduleMetadata({
      providers: [
        // The page reads `:organizationId` from the Secrets Manager layout's route.
        {
          provide: ActivatedRoute,
          useValue: {
            parent: { paramMap: of(convertToParamMap({ organizationId: "org-example" })) },
          },
        },
        { provide: SecretListService, useValue: { list$: () => list$ } },
      ],
    }),
  ];
}

export default {
  title: "Desktop/Secrets Manager/Secrets Page",
  component: SecretsComponent,
  decorators: [applicationConfig({ providers: [provideNoopAnimations()] })],
} as Meta<SecretsComponent>;

type Story = StoryObj<SecretsComponent>;

export const Default: Story = { decorators: withList(of(loaded)) };

export const Loading: Story = { decorators: withList(NEVER) };

export const LoadFailed: Story = {
  decorators: withList(of<SecretListState>({ status: "error" })),
};
