import { of } from "rxjs";

import { UserNotificationSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/user-notification-settings.service";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";

import { NotificationsSettingsComponent } from "./notifications.component";

describe("NotificationsSettingsComponent", () => {
  it("loads and saves where passkey prompts are shown", async () => {
    const setShowPasskeyPromptsInToolbarPopup = jest.fn();
    const component = new NotificationsSettingsComponent(
      {
        enableAddedLoginPrompt$: of(true),
        enableChangedPasswordPrompt$: of(true),
      } as unknown as UserNotificationSettingsServiceAbstraction,
      {
        enablePasskeys$: of(true),
        showPasskeyPromptsInToolbarPopup$: of(false),
        setShowPasskeyPromptsInToolbarPopup,
      } as unknown as VaultSettingsService,
    );

    await component.ngOnInit();
    expect(component.showPasskeyPromptsInToolbarPopup).toBe(false);

    component.showPasskeyPromptsInToolbarPopup = true;
    await component.updateShowPasskeyPromptsInToolbarPopup();
    expect(setShowPasskeyPromptsInToolbarPopup).toHaveBeenCalledWith(true);
  });
});
