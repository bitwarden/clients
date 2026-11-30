import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { DialogService } from "@bitwarden/components";

import { LockComponentService, UnlockOptions } from "../services/lock-component.service";
import { WebAuthnPrfUnlockService } from "../services/webauthn-prf-unlock.service";

import { UnlockViaPrfComponent } from "./unlock-via-prf.component";

describe("UnlockViaPrfComponent", () => {
  const userId = "user-id" as UserId;
  const userKey = {} as UserKey;

  let fixture: ComponentFixture<UnlockViaPrfComponent>;
  let component: UnlockViaPrfComponent;
  let webAuthnPrfUnlockService: MockProxy<WebAuthnPrfUnlockService>;
  let lockComponentService: MockProxy<LockComponentService>;
  let dialogService: MockProxy<DialogService>;

  const prfOptions = (popoutOnClick?: boolean): UnlockOptions["prf"] => ({
    enabled: true,
    popoutOnClick,
  });

  // bitButton marks a disabled button with aria-disabled rather than the disabled attribute.
  const buttonDisabled = (): boolean =>
    fixture.nativeElement
      .querySelector('[data-testid="unlock-with-passkey-button"]')
      .getAttribute("aria-disabled") === "true";

  const setPrfOptions = async (options: UnlockOptions["prf"] | null) => {
    fixture.componentRef.setInput("prfOptions", options);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    webAuthnPrfUnlockService = mock<WebAuthnPrfUnlockService>();
    lockComponentService = mock<LockComponentService>();
    dialogService = mock<DialogService>();
    webAuthnPrfUnlockService.isPrfUnlockAvailable.mockResolvedValue(true);
    webAuthnPrfUnlockService.unlockVaultWithPrf.mockResolvedValue(userKey);
    lockComponentService.popOutBrowserExtension.mockResolvedValue();

    await TestBed.configureTestingModule({
      imports: [UnlockViaPrfComponent],
      providers: [
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: WebAuthnPrfUnlockService, useValue: webAuthnPrfUnlockService },
        { provide: LockComponentService, useValue: lockComponentService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: mock<I18nService>({ t: (key: string) => key }) },
        { provide: LogService, useValue: mock<LogService>() },
      ],
    })
      .overrideProvider(DialogService, { useValue: dialogService })
      .compileComponents();

    fixture = TestBed.createComponent(UnlockViaPrfComponent);
    component = fixture.componentInstance;
  });

  describe("options not loaded", () => {
    it("disables the button", async () => {
      await setPrfOptions(null);

      expect(buttonDisabled()).toBe(true);
    });

    it("does not unlock or open a popout on click", async () => {
      await setPrfOptions(null);

      await component.unlockViaPrf();

      expect(webAuthnPrfUnlockService.unlockVaultWithPrf).not.toHaveBeenCalled();
      expect(lockComponentService.popOutBrowserExtension).not.toHaveBeenCalled();
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
    });

    it("enables the button once the options load", async () => {
      await setPrfOptions(null);
      await setPrfOptions(prfOptions(false));

      expect(buttonDisabled()).toBe(false);
    });
  });

  describe.each([
    ["false", false],
    ["absent", undefined],
  ])("popoutOnClick %s", (_, popoutOnClick) => {
    it("unlocks in this window and opens no popout", async () => {
      await setPrfOptions(prfOptions(popoutOnClick));
      const emitted = jest.fn();
      component.unlockSuccess.subscribe(emitted);

      await component.unlockViaPrf();

      expect(webAuthnPrfUnlockService.unlockVaultWithPrf).toHaveBeenCalledWith(userId);
      expect(lockComponentService.popOutBrowserExtension).not.toHaveBeenCalled();
      expect(emitted).toHaveBeenCalledWith(userKey);
    });
  });

  describe("popoutOnClick true", () => {
    beforeEach(async () => {
      await setPrfOptions(prfOptions(true));
    });

    it("opens a popout and does not start the passkey in this window", async () => {
      await component.unlockViaPrf();

      expect(lockComponentService.popOutBrowserExtension).toHaveBeenCalledTimes(1);
      expect(webAuthnPrfUnlockService.unlockVaultWithPrf).not.toHaveBeenCalled();
    });

    it("shows an error and does not start the passkey when the popout fails to open", async () => {
      lockComponentService.popOutBrowserExtension.mockRejectedValue(new Error("no window"));

      await component.unlockViaPrf();

      expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(1);
      expect(webAuthnPrfUnlockService.unlockVaultWithPrf).not.toHaveBeenCalled();
      expect(component.unlocking).toBe(false);
    });
  });
});
