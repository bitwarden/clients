import { CommonModule } from "@angular/common";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { IconButtonModule, ItemModule, MenuModule } from "@bitwarden/components";
import { CipherListView, CopyableCipherFields } from "@bitwarden/sdk-internal";

import { CopyCipherFieldService } from "../../services/copy-cipher-field.service";
import { REVEALABLE_CIPHERS } from "../../tokens/revealable-ciphers.token";

import { VaultItemCopyActionsComponent } from "./item-copy-actions.component";

describe("VaultItemCopyActionsComponent", () => {
  let fixture: ComponentFixture<VaultItemCopyActionsComponent>;
  let component: VaultItemCopyActionsComponent;

  const userId = "user-1" as UserId;
  const revealedCipherService = mock<RevealedCipherService>();
  const revealed$ = new BehaviorSubject<ReadonlyMap<CipherId, CipherView>>(new Map());
  const leasedIds$ = new BehaviorSubject<ReadonlySet<CipherId>>(new Set());

  let i18nService: jest.Mocked<I18nService>;
  let copyCipherFieldService: jest.Mocked<CopyCipherFieldService>;

  beforeEach(async () => {
    i18nService = {
      t: jest.fn((key: string) => `translated-${key}`),
    } as unknown as jest.Mocked<I18nService>;

    revealed$.next(new Map());
    leasedIds$.next(new Set());
    revealedCipherService.revealed$.mockReturnValue(revealed$);
    revealedCipherService.getOrReveal.mockClear();

    copyCipherFieldService = mock<CopyCipherFieldService>();
    copyCipherFieldService.totpAllowed.mockResolvedValue(true);

    await TestBed.configureTestingModule({
      imports: [
        CommonModule,
        JslibModule,
        ItemModule,
        IconButtonModule,
        MenuModule,
        VaultItemCopyActionsComponent,
      ],
      providers: [
        { provide: I18nService, useValue: i18nService },
        { provide: CopyCipherFieldService, useValue: copyCipherFieldService },
        { provide: AccountService, useValue: { activeAccount$: of({ id: userId }) } },
        { provide: RevealedCipherService, useValue: revealedCipherService },
        { provide: REVEALABLE_CIPHERS, useValue: { revealable$: () => leasedIds$ } },
        { provide: CipherService, useValue: mock<CipherService>() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(VaultItemCopyActionsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput("cipher", {
      type: CipherType.Login,
      name: "My cipher",
      viewPassword: true,
      login: { username: null, password: null, totp: null },
      card: { code: null, number: null },
      identity: {
        fullAddressForCopy: null,
        email: null,
        username: null,
        phone: null,
      },
      sshKey: {
        privateKey: null,
        publicKey: null,
        keyFingerprint: null,
      },
      notes: null,
      copyableFields: [],
    } as unknown as CipherViewLike);

    jest
      .spyOn(CipherViewLikeUtils, "hasCopyableValue")
      .mockImplementation(
        (cipher: CipherViewLike & { __copyable?: Record<string, boolean> }, field) => {
          return Boolean(cipher.__copyable?.[field]);
        },
      );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("a restricted cipher under a live lease", () => {
    let revealedView: CipherView;

    beforeEach(() => {
      jest.spyOn(CipherViewLikeUtils, "isCipherListView").mockReturnValue(false);
      fixture.componentRef.setInput("cipher", {
        id: "cipher-1",
        type: CipherType.SecureNote,
        partial: true,
        notes: null,
        copyableFields: [],
      } as unknown as CipherViewLike);

      revealedView = new CipherView();
      revealedView.id = "cipher-1";
      revealedView.type = CipherType.SecureNote;
      revealedView.notes = "the note";
    });

    it("reads the revealed view once it is held", () => {
      revealed$.next(new Map([["cipher-1" as CipherId, revealedView]]));

      expect(component["displayCipher"]()).toBe(revealedView);
    });

    it("keeps the stored copy while nothing is revealed", () => {
      expect(component["displayCipher"]()).toBe(component.cipher());
    });

    it("offers one reveal button for a leased cipher that is not revealed yet", () => {
      leasedIds$.next(new Set(["cipher-1" as CipherId]));
      fixture.detectChanges();

      expect(component["needsReveal"]()).toBe(true);
      expect(fixture.debugElement.queryAll(By.css("button")).length).toBe(1);
    });

    it("reveals nothing until the user asks", async () => {
      leasedIds$.next(new Set(["cipher-1" as CipherId]));

      fixture.detectChanges();
      await fixture.whenStable();

      expect(revealedCipherService.getOrReveal).not.toHaveBeenCalled();
    });

    it("reveals the cipher when the user clicks the reveal button", async () => {
      leasedIds$.next(new Set(["cipher-1" as CipherId]));
      fixture.detectChanges();

      fixture.debugElement.query(By.css("button")).nativeElement.click();
      await fixture.whenStable();

      expect(revealedCipherService.getOrReveal).toHaveBeenCalledWith(userId, "cipher-1");
    });

    it("shows the loading state while the reveal runs", async () => {
      let finish!: (view: CipherView | null) => void;
      revealedCipherService.getOrReveal.mockReturnValue(
        new Promise((resolve) => (finish = resolve)),
      );
      leasedIds$.next(new Set(["cipher-1" as CipherId]));
      fixture.detectChanges();

      const pending = component["reveal"]();
      expect(component["revealing"]()).toBe(true);

      finish(revealedView);
      await pending;
      expect(component["revealing"]()).toBe(false);
    });

    it("stops offering the reveal button once the cipher is revealed", () => {
      leasedIds$.next(new Set(["cipher-1" as CipherId]));
      revealed$.next(new Map([["cipher-1" as CipherId, revealedView]]));

      expect(component["needsReveal"]()).toBe(false);
    });

    it("does not offer a reveal without a live lease", () => {
      expect(component["needsReveal"]()).toBe(false);
    });

    it("does not offer a reveal for a cipher that is not restricted", () => {
      fixture.componentRef.setInput("cipher", {
        id: "cipher-1",
        type: CipherType.SecureNote,
        partial: false,
        copyableFields: [],
      } as unknown as CipherViewLike);
      leasedIds$.next(new Set(["cipher-1" as CipherId]));

      expect(component["needsReveal"]()).toBe(false);
    });
  });

  describe("quick copy action labels", () => {
    beforeEach(() => {
      jest.spyOn(CipherViewLikeUtils, "isCipherListView").mockReturnValue(false);
      fixture.componentRef.setInput("showQuickCopyActions", true);
    });

    const labelFor = (icon: string) =>
      fixture.debugElement
        .query(By.css(`button[bitIconButton="${icon}"]`))
        ?.nativeElement.getAttribute("aria-label");

    it("uses the copy labels when the login fields are populated", () => {
      (component.cipher() as any).__copyable = { username: true, password: true, totp: true };

      fixture.detectChanges();

      expect(labelFor("bwi-user")).toBe("translated-copyUsername");
      expect(labelFor("bwi-key")).toBe("translated-copyPassword");
      expect(labelFor("bwi-clock")).toBe("translated-copyVerificationCode");
    });

    it("uses the empty-state labels when the login fields are not populated", () => {
      (component.cipher() as any).__copyable = { username: false, password: false, totp: false };

      fixture.detectChanges();

      expect(labelFor("bwi-user")).toBe("translated-noUsername");
      expect(labelFor("bwi-key")).toBe("translated-noPassword");
      expect(labelFor("bwi-clock")).toBe("translated-noVerificationCode");
    });

    describe("card cipher", () => {
      beforeEach(() => {
        (component.cipher() as CipherView).type = CipherType.Card;
      });

      it("uses the copy labels when the card fields are populated", () => {
        (component.cipher() as any).__copyable = { cardNumber: true, securityCode: true };

        fixture.detectChanges();

        expect(labelFor("bwi-hashtag")).toBe("translated-copyNumber");
        expect(labelFor("bwi-key")).toBe("translated-copySecurityCode");
      });

      it("uses the empty-state labels when the card fields are not populated", () => {
        (component.cipher() as any).__copyable = { cardNumber: false, securityCode: false };

        fixture.detectChanges();

        expect(labelFor("bwi-hashtag")).toBe("translated-noNumber");
        expect(labelFor("bwi-key")).toBe("translated-noSecurityCode");
      });
    });
  });

  describe("disabled input", () => {
    beforeEach(() => {
      jest.spyOn(CipherViewLikeUtils, "isCipherListView").mockReturnValue(false);
      fixture.componentRef.setInput("showQuickCopyActions", true);
      (component.cipher() as any).__copyable = { username: true, password: true, totp: true };
    });

    const disabledFor = (icon: string) =>
      fixture.debugElement
        .query(By.css(`button[bitIconButton="${icon}"]`))
        ?.nativeElement.getAttribute("aria-disabled");

    it("leaves copy actions enabled by default", async () => {
      fixture.detectChanges();
      await fixture.whenStable();

      expect(disabledFor("bwi-user")).toBeNull();
      expect(disabledFor("bwi-key")).toBeNull();
      expect(disabledFor("bwi-clock")).toBeNull();
    });

    it("disables copy actions when disabled is true", async () => {
      fixture.detectChanges();
      await fixture.whenStable();

      fixture.componentRef.setInput("disabled", true);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(disabledFor("bwi-user")).toBe("true");
      expect(disabledFor("bwi-key")).toBe("true");
      expect(disabledFor("bwi-clock")).toBe("true");
    });

    it("keeps empty-value copy actions disabled after disabled toggles off (list refresh)", async () => {
      // A login with no username: the username quick-copy button should always be disabled.
      (component.cipher() as any).__copyable = { username: false, password: true, totp: true };
      fixture.detectChanges();
      await fixture.whenStable();

      // Simulate a list refresh toggling the disabled input true -> false.
      fixture.componentRef.setInput("disabled", true);
      fixture.detectChanges();
      await fixture.whenStable();

      fixture.componentRef.setInput("disabled", false);
      fixture.detectChanges();
      await fixture.whenStable();

      // The empty username button must remain disabled; the populated ones become enabled again.
      expect(disabledFor("bwi-user")).toBe("true");
      expect(disabledFor("bwi-key")).toBeNull();
      expect(disabledFor("bwi-clock")).toBeNull();
    });
  });

  describe("findSingleCopyableItem", () => {
    it("returns the single item with value", () => {
      const items = [
        { key: "copyUsername", field: "username" as const },
        { key: "copyPassword", field: "password" as const },
      ];

      (component.cipher() as any).__copyable = {
        username: true,
        password: false,
      };

      const result = component.findSingleCopyableItem(component.cipher(), items);

      expect(result).toEqual({
        key: "copyUsername",
        field: "username",
      });
    });

    it("returns null when no items have a value", () => {
      const items = [
        { key: "copyUsername", field: "username" as const },
        { key: "copyPassword", field: "password" as const },
      ];

      (component.cipher() as any).__copyable = {
        username: false,
        password: false,
      };

      const result = component.findSingleCopyableItem(component.cipher(), items);

      expect(result).toBeNull();
    });

    it("returns null when more than one item has a value", () => {
      const items = [
        { key: "copyUsername", field: "username" as const },
        { key: "copyPassword", field: "password" as const },
      ];

      (component.cipher() as any).__copyable = {
        username: true,
        password: true,
      };

      const result = component.findSingleCopyableItem(component.cipher(), items);

      expect(result).toBeNull();
    });
  });

  describe("singleCopyableLogin", () => {
    it("returns username with special-case logic when password is hidden and both username/password exist and no totp", () => {
      (component.cipher() as CipherView).viewPassword = false;

      (component.cipher() as any).__copyable = {
        username: true,
        password: true,
        totp: false,
      };

      const result = component.singleCopyableLogin;

      expect(result).toEqual({
        key: "copyUsername",
        field: "username",
      });
    });

    it("returns null when password is hidden but multiple fields exist, ensuring username and totp are shown in the menu UI", () => {
      (component.cipher() as CipherView).viewPassword = false;

      (component.cipher() as any).__copyable = {
        username: true,
        password: true,
        totp: true,
      };

      const result = component.singleCopyableLogin;

      expect(result).toBeNull();
    });

    it("returns null when password is hidden and password is the only populated login field", () => {
      (component.cipher() as CipherView).viewPassword = false;

      (component.cipher() as any).__copyable = {
        username: false,
        password: true,
        totp: false,
      };

      const result = component.singleCopyableLogin;

      expect(result).toBeNull();
    });

    it("falls back to findSingleCopyableItem when password is visible", () => {
      const findSingleCopyableItemSpy = jest.spyOn(component, "findSingleCopyableItem");
      (component.cipher() as CipherView).viewPassword = true;

      void component.singleCopyableLogin;

      expect(findSingleCopyableItemSpy).toHaveBeenCalled();
    });

    it("returns a full copy-action translation key rather than a bare field name", () => {
      (component.cipher() as CipherView).viewPassword = true;

      (component.cipher() as any).__copyable = {
        username: true,
        password: false,
        totp: false,
      };

      const result = component.singleCopyableLogin;

      // The key must be the existing full-phrase key ("Copy username"), not a lowercased
      // noun fragment composed into a sentence at render time — fragments localize poorly.
      expect(result?.key).toBe("copyUsername");
    });
  });

  describe("singleCopyableCard", () => {
    it("returns security code when it is the only available card value", () => {
      (component.cipher() as any).__copyable = {
        securityCode: true,
        cardNumber: false,
      };

      const result = component.singleCopyableCard;

      expect(result).toEqual({
        key: "copySecurityCode",
        field: "securityCode",
      });
    });

    it("returns null when both card number and security code are available", () => {
      (component.cipher() as any).__copyable = {
        securityCode: true,
        cardNumber: true,
      };

      const result = component.singleCopyableCard;

      expect(result).toBeNull();
    });
  });

  describe("singleCopyableIdentity", () => {
    it("returns the only copyable identity field", () => {
      (component.cipher() as any).__copyable = {
        address: false,
        email: true,
        username: false,
        phone: false,
      };

      const result = component.singleCopyableIdentity;

      expect(result).toEqual({
        key: "copyEmail",
        field: "email",
      });
    });

    it("returns null when multiple identity fields are available", () => {
      (component.cipher() as any).__copyable = {
        address: true,
        email: true,
        username: false,
        phone: false,
      };

      const result = component.singleCopyableIdentity;

      expect(result).toBeNull();
    });
  });

  describe("singleCopyableBankAccount", () => {
    it("returns the only copyable bank account field", () => {
      (component.cipher() as any).__copyable = {
        accountNumber: true,
        routingNumber: false,
        pin: false,
        iban: false,
      };

      const result = component.singleCopyableBankAccount;

      expect(result).toEqual({
        key: "copyAccountNumber",
        field: "accountNumber",
      });
    });

    it("returns null when multiple bank account fields are available", () => {
      (component.cipher() as any).__copyable = {
        accountNumber: true,
        routingNumber: true,
        pin: false,
        iban: false,
      };

      const result = component.singleCopyableBankAccount;

      expect(result).toBeNull();
    });

    it("returns null when no bank account fields are available", () => {
      (component.cipher() as any).__copyable = {
        accountNumber: false,
        routingNumber: false,
        pin: false,
        iban: false,
      };

      const result = component.singleCopyableBankAccount;

      expect(result).toBeNull();
    });
  });

  describe("singleCopyableDriversLicense", () => {
    beforeEach(() => {
      jest
        .spyOn(CipherViewLikeUtils, "hasCopyableValue")
        .mockImplementation(
          (cipher: CipherViewLike & { __copyable?: Record<string, boolean> }, field) => {
            return Boolean(cipher.__copyable?.[field]);
          },
        );
    });

    it("returns the only copyable drivers license field", () => {
      (component.cipher() as any).__copyable = {
        firstName: false,
        middleName: false,
        lastName: false,
        licenseNumber: true,
      };

      const result = component.singleCopyableDriversLicense;

      expect(result).toEqual({
        key: "copyLicenseNumber",
        field: "licenseNumber",
      });
    });

    it("returns null when multiple drivers license fields are available", () => {
      (component.cipher() as any).__copyable = {
        firstName: true,
        middleName: false,
        lastName: true,
        licenseNumber: false,
      };

      const result = component.singleCopyableDriversLicense;

      expect(result).toBeNull();
    });
  });

  describe("has Values in non-list view", () => {
    beforeEach(() => {
      jest.spyOn(CipherViewLikeUtils, "isCipherListView").mockReturnValue(false);
    });

    it("computes hasLoginValues from login fields", () => {
      (component.cipher() as any).__copyable = {
        username: true,
        password: false,
        totp: false,
      };

      (component.cipher() as CipherView).login = {
        username: "user",
        password: null,
        totp: null,
      } as any;

      expect(component.hasLoginValues).toBe(true);

      (component.cipher() as any).__copyable = {
        username: false,
        password: false,
        totp: false,
      };

      (component.cipher() as CipherView).login = {
        username: null,
        password: null,
        totp: null,
      } as any;

      expect(component.hasLoginValues).toBe(false);
    });

    it("does not count password as a login value when password is hidden", () => {
      (component.cipher() as CipherView).viewPassword = false;
      (component.cipher() as any).__copyable = {
        username: false,
        password: true,
        totp: false,
      };

      expect(component.hasLoginValues).toBe(false);
    });

    it("computes hasCardValues from card fields", () => {
      (component.cipher() as CipherView).card = { code: "123", number: null } as any;

      expect(component.hasCardValues).toBe(true);

      (component.cipher() as CipherView).card = { code: null, number: null } as any;

      expect(component.hasCardValues).toBe(false);
    });

    it("computes hasIdentityValues from identity fields", () => {
      (component.cipher() as CipherView).identity = {
        fullAddressForCopy: null,
        email: "test@example.com",
        username: null,
        phone: null,
      } as any;

      expect(component.hasIdentityValues).toBe(true);

      (component.cipher() as CipherView).identity = {
        fullAddressForCopy: null,
        email: null,
        username: null,
        phone: null,
      } as any;

      expect(component.hasIdentityValues).toBe(false);
    });

    it("computes hasSecureNoteValue from notes", () => {
      (component.cipher() as CipherView).notes = "Some note" as any;

      expect(component.hasSecureNoteValue).toBe(true);

      (component.cipher() as CipherView).notes = null as any;

      expect(component.hasSecureNoteValue).toBe(false);
    });

    it("computes hasSshKeyValues from sshKey fields", () => {
      (component.cipher() as CipherView).sshKey = {
        privateKey: "priv",
        publicKey: null,
        keyFingerprint: null,
      } as any;

      expect(component.hasSshKeyValues).toBe(true);

      (component.cipher() as CipherView).sshKey = {
        privateKey: null,
        publicKey: null,
        keyFingerprint: null,
      } as any;

      expect(component.hasSshKeyValues).toBe(false);
    });

    it("computes hasBankAccountValues from bankAccount fields", () => {
      (component.cipher() as CipherView).bankAccount = {
        accountNumber: "123456",
        routingNumber: null,
        pin: null,
        iban: null,
      } as any;

      expect(component.hasBankAccountValues).toBe(true);

      (component.cipher() as CipherView).bankAccount = {
        accountNumber: null,
        routingNumber: null,
        pin: null,
        iban: null,
      } as any;

      expect(component.hasBankAccountValues).toBe(false);
    });

    it("computes hasDriversLicenseValues from driversLicense fields", () => {
      (component.cipher() as CipherView).driversLicense = {
        firstName: "John",
        middleName: null,
        lastName: null,
        licenseNumber: null,
      } as any;

      expect(component.hasDriversLicenseValues).toBe(true);

      (component.cipher() as CipherView).driversLicense = {
        firstName: null,
        middleName: null,
        lastName: null,
        licenseNumber: null,
      } as any;

      expect(component.hasDriversLicenseValues).toBe(false);
    });

    it("computes hasBankAccountValues from bankAccount fields", () => {
      (component.cipher() as CipherView).bankAccount = {
        nameOnAccount: "Jane Doe",
        accountNumber: null,
        routingNumber: null,
        branchNumber: null,
        pin: null,
        iban: null,
        swiftCode: null,
      } as any;

      expect(component.hasBankAccountValues).toBe(true);

      (component.cipher() as CipherView).bankAccount = {
        nameOnAccount: null,
        accountNumber: null,
        routingNumber: null,
        branchNumber: null,
        pin: null,
        iban: null,
        swiftCode: null,
      } as any;

      expect(component.hasBankAccountValues).toBe(false);
    });

    it("computes hasPassportValues from passport fields", () => {
      (component.cipher() as CipherView).passport = {
        givenName: "Jane",
        surname: null,
        passportNumber: null,
        nationalIdentificationNumber: null,
      } as any;

      expect(component.hasPassportValues).toBe(true);

      (component.cipher() as CipherView).passport = {
        givenName: null,
        surname: null,
        passportNumber: null,
        nationalIdentificationNumber: null,
      } as any;

      expect(component.hasPassportValues).toBe(false);
    });
  });

  describe("has Values in list view", () => {
    beforeEach(() => {
      jest.spyOn(CipherViewLikeUtils, "isCipherListView").mockReturnValue(true);
    });

    it("uses hasCopyableValue for login values", () => {
      jest
        .spyOn(CipherViewLikeUtils, "hasCopyableValue")
        .mockImplementation((_cipher, field) => field === "username" || field === "password");

      expect(component.hasLoginValues).toBe(true);

      jest.spyOn(CipherViewLikeUtils, "hasCopyableValue").mockImplementation(() => false);

      expect(component.hasLoginValues).toBe(false);
    });

    it("uses copyableFields for card values", () => {
      (component.cipher() as CipherListView).copyableFields = [
        "CardSecurityCode",
      ] as CopyableCipherFields[];

      expect(component.hasCardValues).toBe(true);

      (component.cipher() as CipherListView).copyableFields = [
        "LoginUsername",
      ] as CopyableCipherFields[];

      expect(component.hasCardValues).toBe(false);
    });

    it("uses copyableFields for identity values", () => {
      (component.cipher() as CipherListView).copyableFields = [
        "IdentityEmail",
      ] as CopyableCipherFields[];

      expect(component.hasIdentityValues).toBe(true);

      (component.cipher() as CipherListView).copyableFields = [
        "LoginUsername",
      ] as CopyableCipherFields[];

      expect(component.hasIdentityValues).toBe(false);
    });

    it("uses copyableFields for secure note value", () => {
      (component.cipher() as CipherListView).copyableFields = [
        "SecureNotes",
      ] as CopyableCipherFields[];

      expect(component.hasSecureNoteValue).toBe(true);

      (component.cipher() as CipherListView).copyableFields = [
        "LoginUsername",
      ] as CopyableCipherFields[];

      expect(component.hasSecureNoteValue).toBe(false);
    });

    it("uses copyableFields for ssh key values", () => {
      (component.cipher() as CipherListView).copyableFields = ["SshKey"] as CopyableCipherFields[];

      expect(component.hasSshKeyValues).toBe(true);

      (component.cipher() as CipherListView).copyableFields = [
        "LoginUsername",
      ] as CopyableCipherFields[];

      expect(component.hasSshKeyValues).toBe(false);
    });

    it("uses copyableFields for bank account values", () => {
      (component.cipher() as CipherListView).copyableFields = [
        "BankAccountAccountNumber",
      ] as CopyableCipherFields[];

      expect(component.hasBankAccountValues).toBe(true);

      (component.cipher() as CipherListView).copyableFields = [
        "LoginUsername",
      ] as CopyableCipherFields[];

      expect(component.hasBankAccountValues).toBe(false);
    });

    it("uses copyableFields for drivers license values", () => {
      (component.cipher() as CipherListView).copyableFields = [
        "DriversLicenseLicenseNumber",
      ] as CopyableCipherFields[];

      expect(component.hasDriversLicenseValues).toBe(true);

      (component.cipher() as CipherListView).copyableFields = [
        "DriversLicenseFirstName",
      ] as CopyableCipherFields[];

      expect(component.hasDriversLicenseValues).toBe(true);

      (component.cipher() as CipherListView).copyableFields = [
        "LoginUsername",
      ] as CopyableCipherFields[];

      expect(component.hasDriversLicenseValues).toBe(false);
    });

    it("uses copyableFields for bank account values", () => {
      (component.cipher() as CipherListView).copyableFields = [
        "BankAccountSwift",
      ] as CopyableCipherFields[];

      expect(component.hasBankAccountValues).toBe(true);

      (component.cipher() as CipherListView).copyableFields = [
        "BankAccountNameOnAccount",
      ] as CopyableCipherFields[];

      expect(component.hasBankAccountValues).toBe(true);

      (component.cipher() as CipherListView).copyableFields = [
        "LoginUsername",
      ] as CopyableCipherFields[];

      expect(component.hasBankAccountValues).toBe(false);
    });

    it("uses copyableFields for passport values", () => {
      (component.cipher() as CipherListView).copyableFields = [
        "PassportNationalIdentificationNumber",
      ] as CopyableCipherFields[];

      expect(component.hasPassportValues).toBe(true);

      (component.cipher() as CipherListView).copyableFields = [
        "PassportGivenName",
      ] as CopyableCipherFields[];

      expect(component.hasPassportValues).toBe(true);

      (component.cipher() as CipherListView).copyableFields = [
        "LoginUsername",
      ] as CopyableCipherFields[];

      expect(component.hasPassportValues).toBe(false);
    });
  });

  describe("singleCopyablePassport", () => {
    beforeEach(() => {
      jest
        .spyOn(CipherViewLikeUtils, "hasCopyableValue")
        .mockImplementation(
          (cipher: CipherViewLike & { __copyable?: Record<string, boolean> }, field) => {
            return Boolean(cipher.__copyable?.[field]);
          },
        );
    });

    it("returns the single populated passport field", () => {
      (component.cipher() as any).__copyable = {
        givenName: false,
        surname: false,
        passportNumber: true,
        nationalIdentificationNumber: false,
      };

      const result = component.singleCopyablePassport;

      expect(result).toEqual({
        key: "copyPassportNumber",
        field: "passportNumber",
      });
    });

    it("returns null when multiple passport fields are populated", () => {
      (component.cipher() as any).__copyable = {
        givenName: false,
        surname: false,
        passportNumber: true,
        nationalIdentificationNumber: true,
      };

      const result = component.singleCopyablePassport;

      expect(result).toBeNull();
    });

    it("returns null when no passport fields are populated", () => {
      (component.cipher() as any).__copyable = {
        givenName: false,
        surname: false,
        passportNumber: false,
        nationalIdentificationNumber: false,
      };

      const result = component.singleCopyablePassport;

      expect(result).toBeNull();
    });
  });

  describe("hasPassportValues in non-list view", () => {
    beforeEach(() => {
      jest.spyOn(CipherViewLikeUtils, "isCipherListView").mockReturnValue(false);
    });

    it("returns true when at least one passport field is populated", () => {
      (component.cipher() as any).passport = { passportNumber: "AB123456" };

      expect(component.hasPassportValues).toBe(true);
    });

    it("returns false when all passport fields are empty", () => {
      (component.cipher() as any).passport = {
        givenName: null,
        surname: null,
        passportNumber: null,
        nationalIdentificationNumber: null,
      };

      expect(component.hasPassportValues).toBe(false);
    });
  });
});
