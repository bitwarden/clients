import { ChangeDetectionStrategy, Component } from "@angular/core";
import { provideRouter, RouterOutlet, Routes, withHashLocation } from "@angular/router";
import { applicationConfig, Decorator, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserId } from "@bitwarden/common/types/guid";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import {
  LayoutComponent,
  NavigationModule,
  StorybookGlobalStateProvider,
} from "@bitwarden/components";
// eslint-disable-next-line no-restricted-imports
import { positionFixedWrapperDecorator } from "@bitwarden/components/src/stories/storybook-decorators";
import { GlobalStateProvider } from "@bitwarden/state";

import { VaultFoldersNavComponent } from "./vault-folders-nav.component";

@Component({
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StoryContentComponent {}

const routes: Routes = [{ path: "**", component: StoryContentComponent }];

/** Renders the story at `url`; hash routing keeps Storybook's own query string intact. */
const atUrl =
  (url: string): Decorator =>
  (storyFn, context) => {
    window.location.hash = url;
    return storyFn(context);
  };

// Full names carry the nesting path, as stored.
const folderNames = [
  "Work",
  "Work/Projects",
  "Work/Projects/Apollo",
  "Work/Projects/Apollo/Staging",
  "Work/Projects/Borealis",
  "Work/Admin",
  "Home",
  "Home/Utilities",
  "Home/Utilities/Internet",
  "Home/Streaming",
  "Finance",
  "Finance/Banking",
  "Finance/Investments",
  "Finance/Investments/Retirement",
  "Travel",
  "Hobbies",
  "Hobbies/Gaming",
  "Hobbies/Gaming/Consoles",
];

const folderId = (name: string) => `folder-${name.toLowerCase().replaceAll("/", "-")}`;

const folders = folderNames.map((name) =>
  Object.assign(new FolderView(), { id: folderId(name), name }),
);

export default {
  title: "Vault/Folders Nav",
  component: VaultFoldersNavComponent,
  decorators: [
    // Resets the hash a previous story left behind.
    atUrl("/vault"),
    positionFixedWrapperDecorator(),
    moduleMetadata({
      imports: [VaultFoldersNavComponent, NavigationModule, LayoutComponent, RouterOutlet],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" as UserId }) } },
        { provide: FolderService, useValue: { folderViews$: () => of(folders) } },
      ],
    }),
    applicationConfig({
      providers: [
        provideRouter(routes, withHashLocation()),
        { provide: GlobalStateProvider, useClass: StorybookGlobalStateProvider },
      ],
    }),
  ],
  render: () => ({
    template: /*html*/ `
      <bit-layout>
        <bit-side-nav>
          <vault-folders-nav />
        </bit-side-nav>
        <router-outlet></router-outlet>
      </bit-layout>
    `,
  }),
} as Meta<VaultFoldersNavComponent>;

type Story = StoryObj<VaultFoldersNavComponent>;

/** Folders nested up to four deep. */
export const Default: Story = {};

/** A parent folder's own page is in view, so its row stays lit. */
export const ParentFolderInView: Story = {
  decorators: [atUrl(`/folders/${folderId("Work")}`)],
};
