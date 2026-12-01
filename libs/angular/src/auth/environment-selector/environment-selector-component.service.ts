/**
 * Lets the shared `EnvironmentSelectorComponent` delegate client-specific behavior to a
 * client-specific implementation.
 */
export abstract class EnvironmentSelectorComponentService {
  /** Whether the menu offers a "self-hosted" option that opens the self-hosted settings dialog. */
  abstract showSelfHostedOption: boolean;

  /**
   * Whether the user can change the environment. When `false`, the editable selector is hidden.
   * A disabled (read-only) selector still shows, so the user can see which server they're on.
   */
  abstract canChangeEnvironment: boolean;
}
