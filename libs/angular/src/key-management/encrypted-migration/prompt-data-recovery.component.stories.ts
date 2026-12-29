import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { provideRouter, withDisabledInitialNavigation } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DialogRef, I18nMockService } from "@bitwarden/components";

import { PromptDataRecoveryComponent } from "./prompt-data-recovery.component";

const platformUtilsServiceFor = (clientType: ClientType): Partial<PlatformUtilsService> => ({
  getClientType: () => clientType,
  launchUri: () => {},
});

export default {
  title: "Key Management/Prompt Data Recovery",
  component: PromptDataRecoveryComponent,
  decorators: [
    applicationConfig({
      providers: [provideNoopAnimations(), provideRouter([], withDisabledInitialNavigation())],
    }),
    moduleMetadata({
      providers: [
        { provide: DialogRef, useValue: { close: () => {} } },
        {
          provide: EnvironmentService,
          useValue: {
            environment$: of({
              getWebVaultUrl: () => "https://vault.bitwarden.com",
            } as Partial<Environment>),
          },
        },
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              updateEncryptionSettingsTitle: "Update your encryption settings",
              dataRecoveryRequiredDesc:
                "Your vault needs attention before your encryption settings can be updated. Run diagnostics to identify and repair the issue.",
              dataRecoveryRequiredWarning:
                "Some of your data is in a state that prevents an upgrade at this time.",
              runDiagnosticsAction: "Run diagnostics",
              openWebApp: "Open web app",
              learnMore: "Learn more",
              later: "Later",
              close: "Close",
              loading: "Loading",
              callout: "Callout",
            }),
        },
      ],
    }),
  ],
} as Meta<PromptDataRecoveryComponent>;

type Story = StoryObj<PromptDataRecoveryComponent>;

export const Web: Story = {
  decorators: [
    moduleMetadata({
      providers: [
        { provide: PlatformUtilsService, useValue: platformUtilsServiceFor(ClientType.Web) },
      ],
    }),
  ],
};

export const BrowserOrDesktop: Story = {
  decorators: [
    moduleMetadata({
      providers: [
        { provide: PlatformUtilsService, useValue: platformUtilsServiceFor(ClientType.Browser) },
      ],
    }),
  ],
};
