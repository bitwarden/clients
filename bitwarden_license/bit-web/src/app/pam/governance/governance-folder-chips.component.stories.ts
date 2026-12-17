import { provideRouter } from "@angular/router";
import { Meta, StoryObj, applicationConfig, moduleMetadata } from "@storybook/angular";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";

import type { NamedRef } from "./governance";
import { GovernanceFolderChipsComponent } from "./governance-folder-chips.component";

const FOLDERS: NamedRef[] = [
  { id: "folder-1", name: "Production" },
  { id: "folder-2", name: "Staging" },
  { id: "folder-3", name: "Shared logins" },
  { id: "folder-4", name: null },
];

const label = (ref: NamedRef) => ref.name ?? `Unknown shared folder (${ref.id.slice(0, 8)})`;
const link = (ref: NamedRef) => ({ route: ["/vault"], queryParams: { collectionId: ref.id } });

export default {
  title: "Web/PAM/Governance/Folder chips",
  component: GovernanceFolderChipsComponent,
  decorators: [
    moduleMetadata({
      imports: [GovernanceFolderChipsComponent],
      providers: [
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              pamGovernanceMoreChip: "+__$1__",
              pamGovernanceMoreReachableSharedFolderRevised:
                "__$1__ more accessible shared folders",
              pamGovernanceMoreProtectedSharedFolderRevised:
                "__$1__ more controlled shared folders",
              pamGovernanceNone: "None",
              pamGovernanceReachableThroughRevised: "Accessible in",
              pamGovernanceProtectedInRevised: "Controlled in",
              close: "Close",
            }),
        },
      ],
    }),
    applicationConfig({
      providers: [provideRouter([])],
    }),
  ],
  args: { folders: FOLDERS.slice(0, 2), variant: "reachable", label, link, rowLabel: "Prod DB" },
} as Meta<GovernanceFolderChipsComponent>;

type Story = StoryObj<GovernanceFolderChipsComponent>;

export const NoFolders: Story = { args: { folders: [] } };

export const OneFolder: Story = { args: { folders: FOLDERS.slice(0, 1) } };

/** The first folder and a "+1" button that opens the rest in a popover. */
export const TwoFolders: Story = {};

export const FourFolders: Story = { args: { folders: FOLDERS } };

export const ProtectedOneFolder: Story = {
  args: { variant: "protected", folders: FOLDERS.slice(0, 1) },
};

export const ProtectedFourFolders: Story = { args: { variant: "protected", folders: FOLDERS } };

/** The viewer cannot open a folder, so each chip is plain text. */
export const WithoutLinks: Story = { args: { folders: FOLDERS, link: () => null } };

export const ProtectedWithoutLinks: Story = {
  args: { variant: "protected", folders: FOLDERS, link: () => null },
};
