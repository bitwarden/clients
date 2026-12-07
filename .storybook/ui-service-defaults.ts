import { inject, Provider } from "@angular/core";
import { provideAnimations } from "@angular/platform-browser/animations";
import { action } from "storybook/actions";

import { ClientType } from "@bitwarden/common/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { ValidationService as DefaultValidationService } from "@bitwarden/common/platform/services/validation.service";
import { DialogService, ToastModule, ToastService } from "@bitwarden/components";
import { ConsoleLogService } from "@bitwarden/logging";
import { safeProvider } from "@bitwarden/ui-common";

class StorybookPlatformUtilsService implements Partial<PlatformUtilsService> {
  private toastService = inject(ToastService);

  constructor(private readonly clientType: ClientType) {}

  getClientType = () => this.clientType;
  isSelfHost = () => false;
  isDev = () => false;
  getApplicationVersion = () => Promise.resolve("2026.1.0");
  copyToClipboard = action("copyToClipboard");
  launchUri = action("launchUri");

  showToast: PlatformUtilsService["showToast"] = (variant, title, message) => {
    action("showToast")(variant, title, message);
    this.toastService.showToast({ variant, title, message });
  };
}

/** Real or harmless defaults for common UI services. A story's own provider takes precedence. */
export const uiServiceDefaults = (clientType: ClientType): Provider[] => [
  // The toast component uses @angular/animations.
  provideAnimations(),
  ToastModule.forRoot().providers!,
  DialogService,
  { provide: LogService, useValue: new ConsoleLogService(true) },
  {
    provide: PlatformUtilsService,
    useFactory: () => new StorybookPlatformUtilsService(clientType),
  },
  safeProvider({
    provide: ValidationService,
    useClass: DefaultValidationService,
    deps: [I18nService, PlatformUtilsService],
  }),
];
