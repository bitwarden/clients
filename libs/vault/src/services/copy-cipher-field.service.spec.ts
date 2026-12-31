import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService, Account } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { EventCollectionService, EventType } from "@bitwarden/common/dirt/event-logs";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";
import { CipherRepromptType, CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { CopyClickListener, ToastService } from "@bitwarden/components";

import { CopyAction, CopyCipherFieldService, PasswordRepromptService } from "..";

describe("CopyCipherFieldService", () => {
  let service: CopyCipherFieldService;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let toastService: MockProxy<ToastService>;
  let eventCollectionService: MockProxy<EventCollectionService>;
  let passwordRepromptService: MockProxy<PasswordRepromptService>;
  let totpService: MockProxy<TotpService>;
  let i18nService: MockProxy<I18nService>;
  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let accountService: MockProxy<AccountService>;
  let copyListener: MockProxy<CopyClickListener>;
  const userId = "userId";

  function createService(listener?: CopyClickListener) {
    return new CopyCipherFieldService(
      platformUtilsService,
      toastService,
      eventCollectionService,
      passwordRepromptService,
      totpService,
      i18nService,
      billingAccountProfileStateService,
      accountService,
      listener,
    );
  }

  beforeEach(() => {
    platformUtilsService = mock<PlatformUtilsService>();
    toastService = mock<ToastService>();
    eventCollectionService = mock<EventCollectionService>();
    passwordRepromptService = mock<PasswordRepromptService>();
    totpService = mock<TotpService>();
    i18nService = mock<I18nService>();
    billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    accountService = mock<AccountService>();
    copyListener = mock<CopyClickListener>();

    accountService.activeAccount$ = of({ id: userId } as Account);

    service = createService(copyListener);
  });

  describe("copy", () => {
    let cipher: CipherView;
    let valueToCopy: string;
    let actionType: CopyAction;
    let skipReprompt: boolean;

    beforeEach(() => {
      cipher = mock<CipherView>();
      valueToCopy = "test";
      actionType = "username";
      skipReprompt = false;
    });

    it("should return early when valueToCopy is null", async () => {
      valueToCopy = null;
      const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
      expect(result).toBeFalsy();
      expect(platformUtilsService.copyToClipboard).not.toHaveBeenCalled();
    });

    it("should return early without a toast when valueToCopy is an empty string", async () => {
      valueToCopy = "";
      const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
      expect(result).toBeFalsy();
      expect(platformUtilsService.copyToClipboard).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(eventCollectionService.collect).not.toHaveBeenCalled();
      expect(copyListener.onCopy).not.toHaveBeenCalled();
    });

    it("should copy value to clipboard", async () => {
      const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
      expect(result).toBeTruthy();
      expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(valueToCopy);
    });

    it("should notify the copy listener once after requesting the clipboard write", async () => {
      copyListener.onCopy.mockImplementation(() => {
        expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(valueToCopy);
      });

      expect(await service.copy(valueToCopy, actionType, cipher)).toBe(true);

      expect(copyListener.onCopy).toHaveBeenCalledTimes(1);
      expect(copyListener.onCopy).toHaveBeenCalledWith(valueToCopy);
    });

    it("should copy values when no copy listener is provided", async () => {
      expect(await createService().copy(valueToCopy, actionType, cipher)).toBe(true);
      expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(valueToCopy);
    });

    it("should show a success toast on copy", async () => {
      i18nService.t.mockReturnValueOnce("Username").mockReturnValueOnce("Username copied");
      const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
      expect(result).toBeTruthy();
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "Username copied",
        title: "",
      });
      expect(i18nService.t).toHaveBeenCalledWith("username");
      expect(i18nService.t).toHaveBeenCalledWith("valueCopied", "Username");
    });

    describe("password reprompt", () => {
      beforeEach(() => {
        actionType = "password";
        cipher.reprompt = CipherRepromptType.Password;
      });

      it("should show password prompt when actionType requires it", async () => {
        passwordRepromptService.showPasswordPrompt.mockResolvedValue(true);
        const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
        expect(result).toBeTruthy();
        expect(passwordRepromptService.showPasswordPrompt).toHaveBeenCalled();
      });

      it("should skip password prompt when cipher.reprompt is 'None'", async () => {
        cipher.reprompt = CipherRepromptType.None;
        const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
        expect(result).toBeTruthy();
        expect(passwordRepromptService.showPasswordPrompt).not.toHaveBeenCalled();
        expect(platformUtilsService.copyToClipboard).toHaveBeenCalled();
      });

      it("should skip password prompt when skipReprompt is true", async () => {
        skipReprompt = true;
        const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
        expect(result).toBeTruthy();
        expect(passwordRepromptService.showPasswordPrompt).not.toHaveBeenCalled();
      });

      it("should not show password prompt when valueToCopy is empty", async () => {
        const result = await service.copy("", actionType, cipher, skipReprompt);
        expect(result).toBeFalsy();
        expect(passwordRepromptService.showPasswordPrompt).not.toHaveBeenCalled();
        expect(platformUtilsService.copyToClipboard).not.toHaveBeenCalled();
      });

      it("should return early when password prompt is not confirmed", async () => {
        passwordRepromptService.showPasswordPrompt.mockResolvedValue(false);
        const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
        expect(result).toBeFalsy();
        expect(platformUtilsService.copyToClipboard).not.toHaveBeenCalled();
        expect(copyListener.onCopy).not.toHaveBeenCalled();
      });
    });

    describe("totp", () => {
      beforeEach(() => {
        actionType = "totp";
        cipher.type = CipherType.Login;
        cipher.login = new LoginView();
        cipher.login.totp = "secret-totp";
        cipher.reprompt = CipherRepromptType.None;
        cipher.organizationUseTotp = false;
      });

      it("should get TOTP code when allowed from premium", async () => {
        billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(true));
        totpService.getCode$.mockReturnValue(of({ code: "123456", period: 30 }));
        const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
        expect(result).toBeTruthy();
        expect(totpService.getCode$).toHaveBeenCalledWith(valueToCopy);
        expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith("123456");
        expect(copyListener.onCopy).toHaveBeenCalledWith("123456");
        expect(billingAccountProfileStateService.hasPremiumFromAnySource$).toHaveBeenCalledWith(
          userId,
        );
      });

      it("should get TOTP code when allowed from organization", async () => {
        cipher.organizationUseTotp = true;
        totpService.getCode$.mockReturnValue(of({ code: "123456", period: 30 }));
        const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
        expect(result).toBeTruthy();
        expect(totpService.getCode$).toHaveBeenCalledWith(valueToCopy);
        expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith("123456");
      });

      it("should return early when the user is not allowed to use TOTP", async () => {
        billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));
        const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
        expect(result).toBeFalsy();
        expect(totpService.getCode$).not.toHaveBeenCalled();
        expect(platformUtilsService.copyToClipboard).not.toHaveBeenCalled();
        expect(copyListener.onCopy).not.toHaveBeenCalled();
        expect(billingAccountProfileStateService.hasPremiumFromAnySource$).toHaveBeenCalledWith(
          userId,
        );
      });

      it("should return early when TOTP is not set", async () => {
        cipher.login.totp = null;
        const result = await service.copy(valueToCopy, actionType, cipher, skipReprompt);
        expect(result).toBeFalsy();
        expect(totpService.getCode$).not.toHaveBeenCalled();
        expect(platformUtilsService.copyToClipboard).not.toHaveBeenCalled();
      });
    });

    it("should collect an event when actionType has one", async () => {
      actionType = "password";
      skipReprompt = true;
      await service.copy(valueToCopy, actionType, cipher, skipReprompt);
      expect(eventCollectionService.collect).toHaveBeenCalledWith(
        EventType.Cipher_ClientCopiedPassword,
        cipher.id,
        false,
        cipher.organizationId,
      );
    });

    describe("bank account fields", () => {
      beforeEach(() => {
        cipher.reprompt = CipherRepromptType.Password;
        skipReprompt = false;
      });

      it.each(["accountNumber", "pin", "iban", "swiftCode"] as CopyAction[])(
        "requires password reprompt for protected field: %s",
        async (action) => {
          passwordRepromptService.showPasswordPrompt.mockResolvedValue(true);
          const result = await service.copy(valueToCopy, action, cipher, skipReprompt);
          expect(result).toBeTruthy();
          expect(passwordRepromptService.showPasswordPrompt).toHaveBeenCalled();
        },
      );

      it.each(["nameOnAccount", "routingNumber", "branchNumber"] as CopyAction[])(
        "does not require password reprompt for non-protected field: %s",
        async (action) => {
          const result = await service.copy(valueToCopy, action, cipher, skipReprompt);
          expect(result).toBeTruthy();
          expect(passwordRepromptService.showPasswordPrompt).not.toHaveBeenCalled();
          expect(platformUtilsService.copyToClipboard).toHaveBeenCalled();
        },
      );

      it.each([
        ["accountNumber", EventType.Cipher_ClientCopiedBankAccountNumber],
        ["pin", EventType.Cipher_ClientCopiedBankAccountPin],
        ["iban", EventType.Cipher_ClientCopiedIban],
        ["swiftCode", EventType.Cipher_ClientCopiedSwiftCode],
      ] as [CopyAction, EventType][])("collects %s event when copied", async (action, event) => {
        skipReprompt = true;
        await service.copy(valueToCopy, action, cipher, skipReprompt);
        expect(eventCollectionService.collect).toHaveBeenCalledWith(
          event,
          cipher.id,
          false,
          cipher.organizationId,
        );
      });

      it.each(["nameOnAccount", "routingNumber", "branchNumber"] as CopyAction[])(
        "does not collect an event for %s",
        async (action) => {
          skipReprompt = true;
          await service.copy(valueToCopy, action, cipher, skipReprompt);
          expect(eventCollectionService.collect).not.toHaveBeenCalled();
        },
      );
    });

    describe("passport fields", () => {
      beforeEach(() => {
        cipher.reprompt = CipherRepromptType.None;
        skipReprompt = true;
      });

      it("collects an event when nationalIdentificationNumber is copied", async () => {
        await service.copy(valueToCopy, "nationalIdentificationNumber", cipher, skipReprompt);
        expect(eventCollectionService.collect).toHaveBeenCalledWith(
          EventType.Cipher_ClientCopiedNationalIdentificationNumber,
          cipher.id,
          false,
          cipher.organizationId,
        );
      });

      it("collects an event when passportNumber is copied", async () => {
        await service.copy(valueToCopy, "passportNumber", cipher, skipReprompt);
        expect(eventCollectionService.collect).toHaveBeenCalledWith(
          EventType.Cipher_ClientCopiedPassportNumber,
          cipher.id,
          false,
          cipher.organizationId,
        );
      });
    });

    describe("name fields", () => {
      beforeEach(() => {
        cipher.reprompt = CipherRepromptType.Password;
        skipReprompt = false;
        passwordRepromptService.showPasswordPrompt.mockClear();
      });

      it.each(["givenName", "surname"] as CopyAction[])(
        "does not require password reprompt for %s",
        async (action) => {
          const result = await service.copy(valueToCopy, action, cipher, skipReprompt);
          expect(result).toBeTruthy();
          expect(passwordRepromptService.showPasswordPrompt).not.toHaveBeenCalled();
        },
      );

      it.each(["givenName", "surname"] as CopyAction[])(
        "does not collect an event for %s",
        async (action) => {
          skipReprompt = true;
          await service.copy(valueToCopy, action, cipher, skipReprompt);
          expect(eventCollectionService.collect).not.toHaveBeenCalled();
        },
      );
    });
  });
});
