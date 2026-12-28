import { ActivatedRoute, RouterModule } from "@angular/router";
import { Meta, StoryObj, moduleMetadata } from "@storybook/angular";
import { of } from "rxjs";

import { EnvironmentSelectorComponentService } from "@bitwarden/angular/auth/environment-selector/environment-selector-component.service";
import { DeactivatedOrg } from "@bitwarden/assets/svg";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { EventCollectionService } from "@bitwarden/common/dirt/event-logs";
import { ClientType } from "@bitwarden/common/enums";
import { AvailableRegionsService } from "@bitwarden/common/platform/abstractions/available-regions.service";
import {
  EnvironmentService,
  Region,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { UserId } from "@bitwarden/common/types/guid";
import { AnonLayoutComponent, I18nMockService } from "@bitwarden/components";
import { MessageSender } from "@bitwarden/messaging";

import { PhishingWarningComponent } from "./phishing-warning.component";
import { ProtectedByComponent } from "./protected-by-component";

class MockPlatformUtilsService implements Partial<PlatformUtilsService> {
  getApplicationVersion = () => Promise.resolve("Version 2024.1.1");
  getClientType = () => ClientType.Web;
}

/**
 * Helper function to create ActivatedRoute mock with query parameters
 */
function mockActivatedRoute(queryParams: Record<string, string>) {
  return {
    provide: ActivatedRoute,
    useValue: {
      queryParamMap: of({
        get: (key: string) => queryParams[key] || null,
      }),
      queryParams: of(queryParams),
    },
  };
}

type StoryArgs = {
  phishingHost: string;
};

export default {
  title: "Browser/DIRT/Phishing Warning",
  component: PhishingWarningComponent,
  decorators: [
    moduleMetadata({
      imports: [AnonLayoutComponent, ProtectedByComponent, RouterModule],
      providers: [
        {
          provide: PlatformUtilsService,
          useClass: MockPlatformUtilsService,
        },
        {
          provide: MessageSender,
          useValue: {
            // eslint-disable-next-line no-console
            send: (...args: any[]) => console.debug("MessageSender called with:", args),
          } as Partial<MessageSender>,
        },
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              accessing: "Accessing",
              selfHostedServer: "self-hosted",
              appLogoLabel: "Bitwarden logo",
              phishingPageTitleV2: "Phishing attempt detected",
              phishingPageCloseTabV2: "Close this tab",
              phishingPageSummary:
                "The site you are attempting to visit is a known malicious site and a security risk.",
              phishingPageContinueV2: "Continue to this site (not recommended)",
              phishingPageExplanation1: "This site was found in ",
              phishingPageExplanation2:
                ", an open-source list of known phishing sites used for stealing personal and sensitive information.",
              phishingPageLearnMore: "Learn more about phishing detection",
              protectedBy: (product) => `Protected by ${product}`,
              learnMore: "Learn more",
              danger: "error",
              close: "Close",
              callout: "Callout",
            }),
        },
        {
          provide: EnvironmentService,
          useValue: {
            environment$: of({
              getRegion: () => Region.US,
              getHostname: () => "bitwarden.com",
            }),
            availableRegions: () => [{ key: Region.US, domain: "bitwarden.com", urls: {} }],
          },
        },
        {
          provide: AvailableRegionsService,
          useValue: {
            availableRegions$: of([]),
          } as Partial<AvailableRegionsService>,
        },
        {
          provide: EnvironmentSelectorComponentService,
          useValue: {
            showSelfHostedOption: true,
            canChangeEnvironment: true,
          } satisfies EnvironmentSelectorComponentService,
        },
        mockActivatedRoute({ phishingUrl: "http://malicious-example.com" }),
        {
          provide: EventCollectionService,
          useValue: {
            collect: () => Promise.resolve(),
          } as Partial<EventCollectionService>,
        },
        {
          provide: AccountService,
          useValue: {
            activeAccount$: of({ id: "test-user-id" as UserId }),
          } as Partial<AccountService>,
        },
        {
          provide: OrganizationService,
          useValue: {
            organizations$: () => of([]),
          } as Partial<OrganizationService>,
        },
      ],
    }),
  ],
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <auth-anon-layout
        [icon]="null"
        [hideBackgroundIllustration]="true"
      >
        <dirt-phishing-warning></dirt-phishing-warning>
        <dirt-phishing-protected-by slot="secondary"></dirt-phishing-protected-by>
      </auth-anon-layout>
    `,
  }),
  args: {
    pageIcon: DeactivatedOrg,
  },
} satisfies Meta<StoryArgs & { pageIcon: any }>;

type Story = StoryObj<StoryArgs & { pageIcon: any }>;

export const Default: Story = {
  decorators: [
    moduleMetadata({
      providers: [mockActivatedRoute({ phishingUrl: "http://malicious-example.com" })],
    }),
  ],
};

export const LongHostname: Story = {
  decorators: [
    moduleMetadata({
      providers: [
        mockActivatedRoute({
          phishingUrl:
            "http://verylongsuspiciousphishingdomainnamethatmightwrapmaliciousexample.com",
        }),
      ],
    }),
  ],
};
