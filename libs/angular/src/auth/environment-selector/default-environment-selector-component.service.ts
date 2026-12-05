import { EnvironmentSelectorComponentService } from "./environment-selector-component.service";

/**
 * Used by the clients that change their environment in place (desktop and the browser extension):
 * the user can always change the environment, including to a self-hosted server.
 */
export class DefaultEnvironmentSelectorComponentService implements EnvironmentSelectorComponentService {
  showSelfHostedOption = true;
  canChangeEnvironment = true;
}
