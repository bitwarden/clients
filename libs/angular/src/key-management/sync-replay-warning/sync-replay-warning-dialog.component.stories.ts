import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DialogRef, I18nMockService } from "@bitwarden/components";

import { SyncReplayWarningDialogComponent } from "./sync-replay-warning-dialog.component";

export default {
  title: "Key Management/Sync Replay Warning",
  component: SyncReplayWarningDialogComponent,
  decorators: [
    applicationConfig({ providers: [provideNoopAnimations()] }),
    moduleMetadata({
      providers: [
        { provide: DialogRef, useValue: { close: () => {} } },
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              syncReplayWarningTitle: "Possible downgrade attack",
              syncReplayWarningDesc:
                "The server tried to switch your account back to older, weaker encryption. This may be an attack. The sync was refused. If you ignore this warning, your vault will not sync and may be outdated or empty.",
              logOut: "Log out",
              ignore: "Ignore",
              loading: "Loading",
            }),
        },
      ],
    }),
  ],
} as Meta<SyncReplayWarningDialogComponent>;

type Story = StoryObj<SyncReplayWarningDialogComponent>;

export const Default: Story = {};
