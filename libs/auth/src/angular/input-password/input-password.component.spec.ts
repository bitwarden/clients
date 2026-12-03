import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { ZXCVBNResult } from "zxcvbn";

import { AuditService } from "@bitwarden/common/abstractions/audit.service";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { MasterPasswordPolicyOptions } from "@bitwarden/common/admin-console/models/domain/master-password-policy-options";
import { DefaultPolicyService } from "@bitwarden/common/admin-console/services/policy/default-policy.service";
import { MasterPasswordServiceAbstraction } from "@bitwarden/common/key-management/master-password/abstractions/master-password.service.abstraction";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { PasswordStrengthServiceAbstraction } from "@bitwarden/common/tools/password-strength";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
// eslint-disable-next-line no-restricted-imports
import { DialogService, ToastService } from "@bitwarden/components";
import {
  PasswordGenerationServiceAbstraction,
  PasswordGeneratorOptions,
} from "@bitwarden/generator-legacy";
import { KdfConfigService } from "@bitwarden/key-management";

import { InputPasswordComponent, InputPasswordFlow } from "./input-password.component";

const UPPERCASE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWERCASE = "abcdefghijklmnopqrstuvwxyz";
const NUMBERS = "0123456789";
const SPECIAL = "!@#$%^&*";

/**
 * Generates a password honoring the character class and length contract of
 * {@link PasswordGeneratorOptions}, the way the real generator does.
 *
 * The defect was that the component never asked the generator for a
 * policy-compliant password, so a stub returning a canned string would pass
 * whether or not the bug is present. Honoring the contract here keeps the
 * assertions genuinely about the options the component computes.
 */
function generateFromOptions(options: PasswordGeneratorOptions): string {
  const required: string[] = [];
  let pool = "";

  const classes: [boolean | undefined, number | undefined, string][] = [
    [options.uppercase, options.minUppercase, UPPERCASE],
    [options.lowercase, options.minLowercase, LOWERCASE],
    [options.number, options.minNumber, NUMBERS],
    [options.special, options.minSpecial, SPECIAL],
  ];

  for (const [enabled, minimum, alphabet] of classes) {
    if (!enabled) {
      continue;
    }
    pool += alphabet;
    for (let i = 0; i < (minimum ?? 0); i++) {
      // Vary the character so the result does not look like a repeated run.
      required.push(alphabet[required.length % alphabet.length]);
    }
  }

  if (pool === "") {
    pool = LOWERCASE;
  }

  const length = Math.max(options.length ?? 0, required.length);
  while (required.length < length) {
    required.push(pool[(required.length * 7) % pool.length]);
  }

  return required.join("");
}

describe("InputPasswordComponent", () => {
  let component: InputPasswordComponent;
  let fixture: ComponentFixture<InputPasswordComponent>;
  let passwordGenerationService: MockProxy<PasswordGenerationServiceAbstraction>;

  /** The real policy check; a pure function of its inputs. */
  const evaluateMasterPassword = DefaultPolicyService.prototype.evaluateMasterPassword;

  /**
   * Stands in for zxcvbn, which cannot be loaded under this project's jest
   * preset. Scores on breadth of character classes and length, which is enough
   * to separate a policy-shaped password from the admin's weaker default.
   */
  function score(password: string): 0 | 1 | 2 | 3 | 4 {
    const classes = [/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((c) =>
      c.test(password),
    ).length;
    const points = classes + (password.length >= 16 ? 1 : 0);
    return Math.min(4, Math.max(0, points - 1)) as 0 | 1 | 2 | 3 | 4;
  }

  /** The generator preferences of the admin driving the form. */
  const adminSavedOptions: PasswordGeneratorOptions = {
    type: "password",
    length: 14,
    uppercase: false,
    minUppercase: 0,
    lowercase: true,
    minLowercase: 1,
    number: false,
    minNumber: 0,
    special: false,
    minSpecial: 0,
  };

  /** Mirrors the ticket: Strong complexity, 16 characters, all classes required. */
  function strictPolicy() {
    return Object.assign(new MasterPasswordPolicyOptions(), {
      minComplexity: 3,
      minLength: 16,
      requireUpper: true,
      requireLower: true,
      requireNumbers: true,
      requireSpecial: true,
    });
  }

  beforeEach(async () => {
    passwordGenerationService = mock<PasswordGenerationServiceAbstraction>();
    passwordGenerationService.getOptions.mockResolvedValue([adminSavedOptions, {} as never]);
    passwordGenerationService.generatePassword.mockImplementation(async (options) =>
      generateFromOptions(options),
    );

    // Required by the child strength component; the assertions score directly.
    const passwordStrengthService = mock<PasswordStrengthServiceAbstraction>();
    passwordStrengthService.getPasswordStrength.mockImplementation(
      (password) => ({ score: score(password) }) as ZXCVBNResult,
    );

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key) => key);

    await TestBed.configureTestingModule({
      imports: [InputPasswordComponent],
      providers: [
        { provide: AuditService, useValue: mock<AuditService>() },
        { provide: CipherService, useValue: mock<CipherService>() },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: I18nService, useValue: i18nService },
        { provide: KdfConfigService, useValue: mock<KdfConfigService>() },
        {
          provide: MasterPasswordServiceAbstraction,
          useValue: mock<MasterPasswordServiceAbstraction>(),
        },
        { provide: PasswordGenerationServiceAbstraction, useValue: passwordGenerationService },
        { provide: PasswordStrengthServiceAbstraction, useValue: passwordStrengthService },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: PolicyService, useValue: mock<PolicyService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: ValidationService, useValue: mock<ValidationService>() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(InputPasswordComponent);
    component = fixture.componentInstance;
    component.flow = InputPasswordFlow.ChangePasswordDelegation;
    component.email = "target.user@example.com";
  });

  /** Invokes the protected generate handler the "generate password" button is bound to. */
  async function clickGeneratePassword() {
    const internals = component as unknown as {
      generatePassword: () => Promise<void>;
      formGroup: InputPasswordComponent["formGroup"];
    };
    await internals.generatePassword();
    return internals.formGroup.controls.newPassword.value ?? "";
  }

  describe("generatePassword", () => {
    // Regression test for PM-2790. Account recovery generated a password from the
    // admin's own saved options, so under a stricter organization master password
    // policy the result failed the very check the component applies on submit.
    it("generates a password satisfying the organization master password policy", async () => {
      const policy = strictPolicy();
      component.masterPasswordPolicyOptions = policy;
      fixture.detectChanges();

      const password = await clickGeneratePassword();

      expect(password).not.toBe("");
      expect(password.length).toBeGreaterThanOrEqual(policy.minLength);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[0-9]/);
      expect(password).toMatch(/[^A-Za-z0-9]/);

      // The check that rejected the generated password in the bug report.
      expect(evaluateMasterPassword(score(password), password, policy)).toBe(true);
    });

    it("demonstrates the admin's own options would not satisfy that policy", async () => {
      // Guards the test above: if the admin's saved options already passed, the
      // assertions there would hold with or without the fix.
      const policy = strictPolicy();
      const password = generateFromOptions(adminSavedOptions);

      expect(evaluateMasterPassword(score(password), password, policy)).toBe(false);
    });

    it("requests the policy's character classes and length from the generator", async () => {
      component.masterPasswordPolicyOptions = strictPolicy();
      fixture.detectChanges();

      await clickGeneratePassword();

      expect(passwordGenerationService.generatePassword).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "password",
          uppercase: true,
          lowercase: true,
          number: true,
          special: true,
          length: expect.any(Number),
        }),
      );

      const options = passwordGenerationService.generatePassword.mock.calls[0][0];
      expect(options.length).toBeGreaterThanOrEqual(16);
    });

    it("leaves the admin's own options untouched when no policy applies", async () => {
      // Owners and admins are exempt, so the dialog passes no policy at all.
      component.masterPasswordPolicyOptions = undefined;
      fixture.detectChanges();

      await clickGeneratePassword();

      expect(passwordGenerationService.generatePassword).toHaveBeenCalledWith(
        expect.objectContaining({ length: 14, uppercase: false, special: false }),
      );
    });
  });
});
