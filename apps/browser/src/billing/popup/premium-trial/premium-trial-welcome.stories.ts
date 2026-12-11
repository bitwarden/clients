import { Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DIALOG_DATA, DialogRef, I18nMockService } from "@bitwarden/components";

import { PremiumTrialWelcomeDialogComponent } from "./premium-trial-welcome-dialog.component";

const meta: Meta<PremiumTrialWelcomeDialogComponent> = {
  title: "Browser/Billing/Premium Trial/Welcome",
  component: PremiumTrialWelcomeDialogComponent,
  parameters: {
    docs: {
      description: {
        component:
          "Welcomes a new user who was given a reverse Premium trial, once for each account on a device. The vault is the end state of the design's animation, which is not built; it is decorative and hidden from screen readers. It sits above the title at the sheet's full width, on a gradient backdrop, with the close button over it, as designed. The sheet draws its own frame to do that, since bit-dialog always starts with its title bar.",
      },
    },
  },
  decorators: [
    moduleMetadata({
      providers: [
        { provide: DialogRef, useValue: { close: async (): Promise<void> => {} } },
        // The welcome is told the trial's length by whoever opens it.
        { provide: DIALOG_DATA, useValue: { lengthDays: 30 } },
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              close: "Close",
              loading: "Loading",
              importItems: "Import items",
              premiumTrialWelcomeTitle: "Welcome to your free Bitwarden vault",
              premiumTrialWelcomeBody:
                "We've unlocked Premium for your first __$1__ days. No card needed. After that, you'll switch to the Free plan and can upgrade anytime to keep using Premium features.",
              premiumTrialWelcomeAddItem: "Add item manually",
            }),
        },
      ],
    }),
  ],
  // The welcome is a dialog; rendered directly so the story shows it without a trigger.
  render: () => ({
    template: `<div class="tw-max-w-md"><ng-container *ngComponentOutlet="dialog"></ng-container></div>`,
    props: { dialog: PremiumTrialWelcomeDialogComponent },
  }),
};

export default meta;

/** The welcome sheet as a new trial user first sees it. */
export const Welcome: StoryObj<PremiumTrialWelcomeDialogComponent> = {};
