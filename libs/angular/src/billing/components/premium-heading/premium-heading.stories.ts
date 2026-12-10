import { Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";

import { JslibModule } from "../../../jslib.module";

import { PremiumHeadingComponent } from "./premium-heading.component";

export default {
  title: "Billing/Premium Heading",
  component: PremiumHeadingComponent,
  parameters: {
    docs: {
      description: {
        component:
          "The Premium heading: a premium icon tile with the Premium label, shown above the title of a premium upgrade prompt.",
      },
    },
  },
  decorators: [
    moduleMetadata({
      imports: [JslibModule, PremiumHeadingComponent],
      providers: [
        {
          provide: I18nService,
          useFactory: () => new I18nMockService({ premium: "Premium" }),
        },
      ],
    }),
  ],
} as Meta<PremiumHeadingComponent>;

type Story = StoryObj<PremiumHeadingComponent>;

export const Default: Story = {};
