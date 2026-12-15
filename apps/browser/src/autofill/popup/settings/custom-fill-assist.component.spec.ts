import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { UserTargetingRules } from "@bitwarden/common/autofill/types";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { ToastService } from "@bitwarden/components";

import { PopupRouterCacheService } from "../../../platform/popup/view-cache/popup-router-cache.service";

import { CustomFillAssistComponent } from "./custom-fill-assist.component";

const mockUserId = "user-id" as UserId;

const storedRules: UserTargetingRules = {
  validatedSchemaVersion: "v1",
  hosts: {
    "example.com": {
      forms: [{ category: "account-login", fields: { username: ["input#username"] } }],
    },
  },
};

const storedRulesText = JSON.stringify({ hosts: storedRules.hosts }, null, 2);

const newRulesText = JSON.stringify({
  schemaVersion: "1.1.0",
  hosts: {
    "example.org": {
      forms: [{ category: "account-login", fields: { password: ["input#password"] } }],
    },
  },
});

describe("CustomFillAssistComponent", () => {
  let component: any;
  let userTargetingRules$: BehaviorSubject<UserTargetingRules | null>;
  let domainSettingsService: MockProxy<DomainSettingsService>;
  let toastService: MockProxy<ToastService>;
  let popupRouterCacheService: MockProxy<PopupRouterCacheService>;
  const accountService: FakeAccountService = mockAccountServiceWith(mockUserId);

  function createComponent(initialRules: UserTargetingRules | null) {
    userTargetingRules$ = new BehaviorSubject(initialRules);
    domainSettingsService.userTargetingRules$ = userTargetingRules$;
    domainSettingsService.setUserTargetingRules.mockImplementation(async (rules) => {
      userTargetingRules$.next(rules);
    });

    const fixture = TestBed.createComponent(CustomFillAssistComponent);
    component = fixture.componentInstance;
  }

  beforeEach(() => {
    domainSettingsService = mock<DomainSettingsService>();
    toastService = mock<ToastService>();
    popupRouterCacheService = mock<PopupRouterCacheService>();

    TestBed.configureTestingModule({
      imports: [CustomFillAssistComponent],
      providers: [
        { provide: DomainSettingsService, useValue: domainSettingsService },
        { provide: AccountService, useValue: accountService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: ToastService, useValue: toastService },
        { provide: PopupRouterCacheService, useValue: popupRouterCacheService },
      ],
    });
    TestBed.overrideComponent(CustomFillAssistComponent, { set: { template: "", imports: [] } });
  });

  describe("without stored rules", () => {
    beforeEach(() => createComponent(null));

    it("starts with an empty editor and Save disabled", () => {
      expect(component.rulesControl.value).toBe("");
      expect(component.pristine()).toBe(true);
    });

    it("enables Save once rules are entered", () => {
      component.rulesControl.setValue(newRulesText);

      expect(component.pristine()).toBe(false);
    });

    it("replaces the stored rules with valid input, recording the validated schema version", async () => {
      component.rulesControl.setValue(newRulesText);

      await component.save();

      expect(domainSettingsService.setUserTargetingRules).toHaveBeenCalledWith(
        { validatedSchemaVersion: "v1", hosts: JSON.parse(newRulesText).hosts },
        mockUserId,
      );
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "customFillAssistRulesSaved" }),
      );
      expect(component.pristine()).toBe(true);
    });

    it("does not write state for invalid input, shows an error, and keeps the input", async () => {
      const invalidText = '{ "hosts": { "example.com": { "forms": [] } } }';
      component.rulesControl.setValue(invalidText);

      await component.save();

      expect(domainSettingsService.setUserTargetingRules).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error", message: "customFillAssistRulesInvalid" }),
      );
      expect(component.rulesControl.value).toBe(invalidText);
    });

    it("rejects selectors the browser cannot parse", async () => {
      component.rulesControl.setValue(
        JSON.stringify({
          hosts: {
            "example.com": {
              forms: [{ category: "account-login", fields: { username: ["input[name="] } }],
            },
          },
        }),
      );

      await component.save();

      expect(domainSettingsService.setUserTargetingRules).not.toHaveBeenCalled();
    });
  });

  describe("with stored rules", () => {
    beforeEach(() => createComponent(storedRules));

    it("shows the stored rules as formatted JSON with Save disabled", () => {
      expect(component.rulesControl.value).toBe(storedRulesText);
      expect(component.pristine()).toBe(true);
    });

    it("re-disables Save when the input is edited back to the stored value", () => {
      component.rulesControl.setValue(`${storedRulesText} `);
      expect(component.pristine()).toBe(false);

      component.rulesControl.setValue(storedRulesText);
      expect(component.pristine()).toBe(true);
    });

    it("clears the editor without writing state until Save", () => {
      component.clear();

      expect(component.rulesControl.value).toBe("");
      expect(component.pristine()).toBe(false);
      expect(domainSettingsService.setUserTargetingRules).not.toHaveBeenCalled();
    });

    it("removes the stored rules when an empty editor is saved", async () => {
      component.clear();

      await component.save();

      expect(domainSettingsService.setUserTargetingRules).toHaveBeenCalledWith(null, mockUserId);
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "customFillAssistRulesCleared" }),
      );
    });

    it("does not save when nothing has changed", async () => {
      await component.save();

      expect(domainSettingsService.setUserTargetingRules).not.toHaveBeenCalled();
    });

    it("navigates back on Cancel without writing state", async () => {
      component.rulesControl.setValue(newRulesText);

      await component.cancel();

      expect(popupRouterCacheService.back).toHaveBeenCalled();
      expect(domainSettingsService.setUserTargetingRules).not.toHaveBeenCalled();
    });
  });
});
