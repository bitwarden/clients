import { importProvidersFrom } from "@angular/core";
import { ReactiveFormsModule } from "@angular/forms";
import { BrowserAnimationsModule } from "@angular/platform-browser/animations";
import { ActivatedRoute, Params } from "@angular/router";
import { RouterTestingModule } from "@angular/router/testing";
import { Meta, StoryObj, applicationConfig, moduleMetadata } from "@storybook/angular";
import { of, BehaviorSubject } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { LoginEmailService } from "@bitwarden/auth/common";
import { AccountApiService } from "@bitwarden/common/auth/abstractions/account-api.service";
import { OrganizationInviteService } from "@bitwarden/common/auth/organization-invite";
import { ClientType } from "@bitwarden/common/enums";
import { AvailableRegionsService } from "@bitwarden/common/platform/abstractions/available-regions.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import {
  Environment,
  EnvironmentService,
  Region,
  Urls,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import {
  AnonLayoutWrapperData,
  AnonLayoutWrapperDataService,
  AsyncActionsModule,
  ButtonModule,
  DialogModule,
  FormFieldModule,
  LinkModule,
  ToastOptions,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";

import { EnvironmentSelectorComponentService } from "../../environment-selector/environment-selector-component.service";

import { RegistrationStartComponent } from "./registration-start.component";

export default {
  title: "Auth/Registration/Registration Start",
  component: RegistrationStartComponent,
} as Meta;

const decorators = (options: {
  isSelfHost?: boolean;
  queryParams?: Params;
  clientType?: ClientType;
  defaultRegion?: Region;
  initialLoginEmail?: string;
}) => {
  return [
    moduleMetadata({
      imports: [
        RouterTestingModule,
        DialogModule,
        ReactiveFormsModule,
        FormFieldModule,
        ButtonModule,
        LinkModule,
        TypographyModule,
        AsyncActionsModule,
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { queryParams: of(options.queryParams || {}) },
        },
      ],
    }),
    applicationConfig({
      providers: [
        importProvidersFrom(BrowserAnimationsModule),
        {
          provide: EnvironmentService,
          useValue: {
            globalEnvironment$: of({
              getRegion: () => options.defaultRegion || Region.US,
              getHostname: () => "selfhosted.example.com",
            } as Partial<Environment>),
            availableRegions: () => [
              { key: Region.US, domain: "bitwarden.com", urls: {} },
              { key: Region.EU, domain: "bitwarden.eu", urls: {} },
            ],
            setEnvironment: (region: Region, urls?: Urls) => Promise.resolve({}),
          } as Partial<EnvironmentService>,
        },
        {
          provide: AvailableRegionsService,
          useValue: {
            availableRegions$: of([
              { key: Region.US, domain: "bitwarden.com", urls: {} },
              { key: Region.EU, domain: "bitwarden.eu", urls: {} },
            ]),
          } as Partial<AvailableRegionsService>,
        },
        {
          provide: PlatformUtilsService,
          useValue: {
            isSelfHost: () => options.isSelfHost || false,
            getClientType: () => options.clientType || ClientType.Web,
          } as Partial<PlatformUtilsService>,
        },
        {
          provide: EnvironmentSelectorComponentService,
          useValue: {
            // Mirrors WebEnvironmentSelectorComponentService on web, and the default elsewhere.
            showSelfHostedOption: (options.clientType || ClientType.Web) !== ClientType.Web,
            canChangeEnvironment:
              (options.clientType || ClientType.Web) !== ClientType.Web || !options.isSelfHost,
          } satisfies EnvironmentSelectorComponentService,
        },
        {
          provide: LoginEmailService,
          useValue: {
            loginEmail$: new BehaviorSubject<string | null>(options.initialLoginEmail || null),
          } as Partial<LoginEmailService>,
        },
        {
          provide: AnonLayoutWrapperDataService,
          useValue: {
            setAnonLayoutWrapperData: (data: AnonLayoutWrapperData) => {
              return;
            },
            resetToCachedRouteData: () => {
              return;
            },
          } as Partial<AnonLayoutWrapperDataService>,
        },
        {
          provide: ToastService,
          useValue: {
            showToast: (options: ToastOptions) => {},
          } as Partial<ToastService>,
        },
        {
          provide: AccountApiService,
          useValue: {
            registerSendVerificationEmail: () => Promise.resolve(null),
          } as Partial<AccountApiService>,
        },
        // Stubs for the open-org-invite paths in `ngOnInit` and `submit`. Returning null /
        // false keeps stories on the default (non-overridden) title path and short-circuits
        // the domain-check / seal-blob branches before they touch the network.
        {
          provide: OrganizationInviteService,
          useValue: {
            getOpenOrgInvite: () => Promise.resolve(null),
          } as Partial<OrganizationInviteService>,
        },
        {
          provide: ConfigService,
          useValue: {
            getFeatureFlag: () => Promise.resolve(false),
          } as Partial<ConfigService>,
        },
        {
          provide: ValidationService,
          useValue: {
            showError: () => [],
          } as Partial<ValidationService>,
        },
      ],
    }),
  ];
};

type Story = StoryObj<RegistrationStartComponent>;

export const WebUSRegionExample: Story = {
  render: (args) => ({
    props: args,
    template: `
      <auth-registration-start></auth-registration-start>
      `,
  }),
  decorators: decorators({
    clientType: ClientType.Web,
    queryParams: {},
    defaultRegion: Region.US,
  }),
};

export const WebEURegionExample: Story = {
  render: (args) => ({
    props: args,
    template: `
      <auth-registration-start></auth-registration-start>
      `,
  }),
  decorators: decorators({
    clientType: ClientType.Web,
    queryParams: {},
    defaultRegion: Region.EU,
  }),
};

export const WebUSRegionQueryParamsExample: Story = {
  render: (args) => ({
    props: args,
    template: `
      <auth-registration-start></auth-registration-start>
      `,
  }),
  decorators: decorators({
    clientType: ClientType.Web,
    defaultRegion: Region.US,
    queryParams: { email: "jaredWasHere@bitwarden.com", emailReadonly: "true" },
  }),
};

export const WebUSRegionWithInitialLoginEmailExample: Story = {
  render: (args) => ({
    props: args,
    template: `
      <auth-registration-start></auth-registration-start>
      `,
  }),
  decorators: decorators({
    clientType: ClientType.Web,
    queryParams: {},
    defaultRegion: Region.US,
    initialLoginEmail: "example@bitwarden.com",
  }),
};

export const WebSelfHostExample: Story = {
  render: (args) => ({
    props: args,
    template: `
      <auth-registration-start></auth-registration-start>
      `,
  }),
  decorators: decorators({
    clientType: ClientType.Web,
    queryParams: {},
    defaultRegion: Region.SelfHosted,
    isSelfHost: true,
  }),
};

export const DesktopUSRegionExample: Story = {
  render: (args) => ({
    props: args,
    template: `
      <auth-registration-start></auth-registration-start>
      `,
  }),
  decorators: decorators({
    clientType: ClientType.Desktop,
    defaultRegion: Region.US,
    isSelfHost: false,
  }),
};

export const DesktopEURegionExample: Story = {
  render: (args) => ({
    props: args,
    template: `
      <auth-registration-start></auth-registration-start>
      `,
  }),
  decorators: decorators({
    clientType: ClientType.Desktop,
    defaultRegion: Region.EU,
    isSelfHost: false,
  }),
};

export const DesktopSelfHostExample: Story = {
  render: (args) => ({
    props: args,
    template: `
      <auth-registration-start></auth-registration-start>
      `,
  }),
  decorators: decorators({
    clientType: ClientType.Desktop,
    isSelfHost: true,
    defaultRegion: Region.SelfHosted,
  }),
};

export const BrowserExtensionUSRegionExample: Story = {
  render: (args) => ({
    props: args,
    template: `
      <auth-registration-start></auth-registration-start>
      `,
  }),
  decorators: decorators({
    clientType: ClientType.Browser,
    defaultRegion: Region.US,
    isSelfHost: false,
  }),
};

export const BrowserExtensionEURegionExample: Story = {
  render: (args) => ({
    props: args,
    template: `
      <auth-registration-start></auth-registration-start>
      `,
  }),
  decorators: decorators({
    clientType: ClientType.Browser,
    defaultRegion: Region.EU,
    isSelfHost: false,
  }),
};

export const BrowserExtensionSelfHostExample: Story = {
  render: (args) => ({
    props: args,
    template: `
      <auth-registration-start></auth-registration-start>
      `,
  }),
  decorators: decorators({
    clientType: ClientType.Browser,
    isSelfHost: true,
    defaultRegion: Region.SelfHosted,
  }),
};
