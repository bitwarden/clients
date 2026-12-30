import { Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";
import { UpgradeFlowService } from "@bitwarden/web-vault/app/billing/individual/upgrade/services/upgrade-flow.service";
import { UpgradeNavButtonComponent } from "@bitwarden/web-vault/app/billing/individual/upgrade/upgrade-nav-button/upgrade-nav-button/upgrade-nav-button.component";

export default {
  title: "Billing/Upgrade Navigation Button",
  component: UpgradeNavButtonComponent,
  decorators: [
    moduleMetadata({
      providers: [
        {
          provide: I18nService,
          useFactory: () => {
            return new I18nMockService({
              upgradeYourPlan: "Upgrade your plan",
            });
          },
        },
        {
          provide: ConfigService,
          useValue: {
            getFeatureFlag$: (flag: FeatureFlag) =>
              of(flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths),
          },
        },
        {
          provide: UpgradeFlowService,
          useValue: {
            upgrade: () => Promise.resolve(),
          },
        },
      ],
    }),
  ],
  parameters: {
    design: {
      type: "figma",
      url: "https://www.figma.com/design/l0zlI2VvIU7gPe4MD0mMSH/Price-increase---Premium-Trial?node-id=9451-322099&m=dev",
    },
  },
} as Meta;

type Story = StoryObj<UpgradeNavButtonComponent>;

export const Default: Story = {
  render: (args) => ({
    props: args,
    template: `
      <div class="tw-p-4 tw-bg-background-alt3">
        <app-upgrade-nav-button></app-upgrade-nav-button>
      </div>
    `,
  }),
};
