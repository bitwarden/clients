import { TestBed } from "@angular/core/testing";
import { FormControl } from "@angular/forms";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ToastService } from "@bitwarden/components";
import { ImportError } from "@bitwarden/sdk-internal";

import { OnePasswordImportSummary, OnePasswordSignInDomain } from "../../../sdk";
import {
  ImportStagingServiceAbstraction,
  ImportUpgradeServiceAbstraction,
  StagedImport,
} from "../../../services";
import {
  OnePasswordSsoBrowser,
  OnePasswordSsoSignInClosedError,
} from "../../onepassword/onepassword-sso-browser";
import { ImportOutcome } from "../import-outcome";

import { OnePasswordInlineAuthUi } from "./onepassword/onepassword-inline-auth-ui";
import {
  OnePasswordDirectImportRunner,
  ReturnedToOnePasswordStep,
} from "./onepassword-direct-import-runner";

// `isImportError` is a WASM call; tell SDK errors apart by name instead.
jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  isImportError: (error: unknown) => error instanceof Error && error.name === "ImportError",
}));

function importError(variant: ImportError["variant"]): ImportError {
  return Object.assign(new Error(variant), { name: "ImportError" as const, variant });
}

function summary(skippedVaults = 0): OnePasswordImportSummary {
  return {
    imported: { ciphers: [{ type: 1, count: 2 }], folders: 1, collections: 0 },
    skipped_vaults: Array.from({ length: skippedVaults }, () => ({}) as never),
    skipped_items: [],
  } as OnePasswordImportSummary;
}

/** Lets the pending promise chains run. */
const flush = () => new Promise((resolve) => setTimeout(resolve));

describe("OnePasswordDirectImportRunner", () => {
  let runner: OnePasswordDirectImportRunner;
  let ui: OnePasswordInlineAuthUi;
  let importService: MockProxy<ImportUpgradeServiceAbstraction>;
  let stagingService: MockProxy<ImportStagingServiceAbstraction>;
  let ssoBrowser: MockProxy<OnePasswordSsoBrowser>;
  let toastService: MockProxy<ToastService>;
  let logService: MockProxy<LogService>;
  let ssoSupported: boolean;

  let email: FormControl<string | null>;
  let subdomain: FormControl<string | null>;
  let domain: FormControl<OnePasswordSignInDomain | null>;
  const controls = () => ({ email, subdomain, domain });

  const stage = jest.fn((staged: StagedImport): ImportOutcome => ({ kind: "staged" }) as never);
  const runNow = { stagesImport: false, stage };
  const runStaged = { stagesImport: true, stage };

  beforeEach(() => {
    importService = mock<ImportUpgradeServiceAbstraction>();
    stagingService = mock<ImportStagingServiceAbstraction>();
    ssoBrowser = mock<OnePasswordSsoBrowser>();
    toastService = mock<ToastService>();
    logService = mock<LogService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string, ...args: unknown[]) =>
      args.length > 0 ? `${key}:${args.join(",")}` : key,
    );
    ssoSupported = true;
    Object.defineProperty(ssoBrowser, "supported", { get: () => ssoSupported, configurable: true });
    importService.onePasswordSignInMethods.mockResolvedValue({ password: true, sso: false });
    stage.mockClear();

    TestBed.configureTestingModule({
      providers: [
        OnePasswordDirectImportRunner,
        OnePasswordInlineAuthUi,
        { provide: ImportUpgradeServiceAbstraction, useValue: importService },
        { provide: ImportStagingServiceAbstraction, useValue: stagingService },
        { provide: OnePasswordSsoBrowser, useValue: ssoBrowser },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        { provide: ToastService, useValue: toastService },
      ],
    });
    runner = TestBed.inject(OnePasswordDirectImportRunner);
    ui = TestBed.inject(OnePasswordInlineAuthUi);

    email = new FormControl(" user@example.com ");
    subdomain = new FormControl(" acme ");
    domain = new FormControl<OnePasswordSignInDomain | null>("Europe");
  });

  /** Answers the credentials prompt the runner is showing. */
  async function submitCredentials(secretKey = " A3-KEY ", password = "password"): Promise<void> {
    await flush();
    ui.submitCredentials({ secretKey, password });
  }

  describe("run: importing now", () => {
    it("asks how the account signs in, then for the Secret Key and password, and imports", async () => {
      importService.importOnePassword.mockResolvedValue(summary());

      const outcome = runner.run(controls(), runNow);
      await flush();
      expect(importService.onePasswordSignInMethods).toHaveBeenCalledWith("user@example.com", {
        subdomain: "acme",
        domain: "Europe",
      });
      expect(ui.stage()).toMatchObject({ kind: "credentials", secretKey: "" });
      await submitCredentials();

      await expect(outcome).resolves.toEqual({
        kind: "importedWithSdk",
        sdkSummary: summary().imported,
      });
      expect(importService.importOnePassword).toHaveBeenCalledWith(
        {
          credentials: {
            username: "user@example.com",
            password: "password",
            account_key: "A3-KEY",
            sign_in_address: { subdomain: "acme", domain: "Europe" },
          },
          twoFactorUi: ui.session.twoFactorUi,
        },
        undefined,
        undefined,
        false,
      );
      expect(stage).not.toHaveBeenCalled();
    });

    it("warns when the SDK skipped vaults or items", async () => {
      importService.importOnePassword.mockResolvedValue(summary(2));

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();
      await outcome;

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "warning",
        title: undefined,
        message: "onePasswordPartialImport:2",
      });
    });

    it("asks again after a refused Secret Key, keeping it and marking its field", async () => {
      importService.importOnePassword
        .mockRejectedValueOnce(importError("OnePasswordInvalidSecretKey"))
        .mockResolvedValueOnce(summary());

      const outcome = runner.run(controls(), runNow);
      await submitCredentials(" A3-KEY ");
      await flush();

      expect(ui.stage()).toEqual({
        kind: "credentials",
        secretKey: " A3-KEY ",
        rejection: { field: "secretKey", message: "enterValidSecretKey" },
      });
      await submitCredentials();
      await expect(outcome).resolves.toMatchObject({ kind: "importedWithSdk" });
    });

    it("shows a refusal that names no field in a toast, and still asks again", async () => {
      importService.importOnePassword
        .mockRejectedValueOnce(importError("OnePasswordBadCredentials"))
        .mockResolvedValueOnce(summary());

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();
      await flush();

      expect(ui.stage()).toMatchObject({ kind: "credentials", secretKey: " A3-KEY " });
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: undefined,
        message: "onePasswordCheckCredentials",
      });
      await submitCredentials();
      await outcome;
    });

    it("shows any other failure in a toast and does not ask again", async () => {
      importService.importOnePassword.mockRejectedValue(importError("OnePasswordNetwork"));

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();

      await expect(outcome).resolves.toEqual({ kind: "cancelled" });
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: undefined,
        message: "onePasswordImportError",
      });
    });

    it("logs the error's variant, not its message", async () => {
      importService.importOnePassword.mockRejectedValue(
        Object.assign(importError("OnePasswordNetwork"), { message: "user@example.com" }),
      );

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();
      await outcome;

      expect(logService.error).toHaveBeenCalledWith("1Password importer error: OnePasswordNetwork");
    });

    it("treats a refusal behind the two-step code as a failure, not a wrong Secret Key", async () => {
      importService.importOnePassword.mockImplementation(async (request) => {
        void request.twoFactorUi.provideTotp(0);
        throw importError("OnePasswordBadCredentials");
      });

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();

      await expect(outcome).resolves.toEqual({ kind: "cancelled" });
      expect(toastService.showToast).toHaveBeenCalled();
    });

    it("does nothing when the user leaves during the import", async () => {
      importService.importOnePassword.mockImplementation(async (request) => {
        const code = request.twoFactorUi.provideTotp(0);
        ui.leave();
        await code;
        throw importError("OnePasswordCanceled");
      });

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();

      await expect(outcome).resolves.toEqual({ kind: "cancelled" });
      expect(toastService.showToast).not.toHaveBeenCalled();
    });
  });

  describe("run: staging for the location step", () => {
    it("stages the account and credentials without importing", async () => {
      const outcome = runner.run(controls(), runStaged);
      await submitCredentials();

      await expect(outcome).resolves.toEqual({ kind: "staged" });
      expect(stage).toHaveBeenCalledWith({
        kind: "onepassword",
        account: { email: "user@example.com", subdomain: "acme", domain: "Europe" },
        signIn: { method: "password", secretKey: " A3-KEY ", password: "password" },
      });
      expect(importService.importOnePassword).not.toHaveBeenCalled();
    });

    it("stages a single sign-on account with nothing to ask for", async () => {
      importService.onePasswordSignInMethods.mockResolvedValue({ password: false, sso: true });

      const outcome = runner.run(controls(), runStaged);

      await expect(outcome).resolves.toEqual({ kind: "staged" });
      expect(stage).toHaveBeenCalledWith({
        kind: "onepassword",
        account: { email: "user@example.com", subdomain: "acme", domain: "Europe" },
        signIn: { method: "sso" },
      });
    });
  });

  describe("run: how the account signs in", () => {
    it("imports a single sign-on account through the identity provider", async () => {
      importService.onePasswordSignInMethods.mockResolvedValue({ password: false, sso: true });
      importService.importOnePasswordSso.mockResolvedValue(summary());

      const outcome = await runner.run(controls(), runNow);

      expect(outcome).toMatchObject({ kind: "importedWithSdk" });
      expect(importService.importOnePasswordSso).toHaveBeenCalledWith(
        {
          credentials: {
            username: "user@example.com",
            sign_in_address: { subdomain: "acme", domain: "Europe" },
          },
          ui: ui.session.ssoUi,
        },
        undefined,
        undefined,
        false,
      );
    });

    it("prefers the password when the account offers both", async () => {
      importService.onePasswordSignInMethods.mockResolvedValue({ password: true, sso: true });

      void runner.run(controls(), runNow);
      await flush();

      expect(ui.stage().kind).toBe("credentials");
      expect(importService.importOnePasswordSso).not.toHaveBeenCalled();
    });

    it("marks the email when the account offers no sign-in this client supports", async () => {
      importService.onePasswordSignInMethods.mockResolvedValue({ password: false, sso: false });

      await expect(runner.run(controls(), runNow)).resolves.toEqual({ kind: "cancelled" });

      expect(email.errors).toEqual({ errors: { message: "onePasswordUnsupportedSignIn" } });
    });

    it("says only the password is supported when single sign-on is offered but this client can't", async () => {
      ssoSupported = false;
      importService.onePasswordSignInMethods.mockResolvedValue({ password: false, sso: true });

      await expect(runner.run(controls(), runNow)).resolves.toEqual({ kind: "cancelled" });

      expect(email.errors).toEqual({
        errors: { message: "onePasswordOnlyPasswordLoginTryAgain" },
      });
      expect(importService.importOnePasswordSso).not.toHaveBeenCalled();
    });

    it("marks the sign-in address when 1Password refuses it", async () => {
      importService.onePasswordSignInMethods.mockRejectedValue(
        importError("OnePasswordInvalidSignInAddress"),
      );

      await expect(runner.run(controls(), runNow)).resolves.toEqual({ kind: "cancelled" });

      expect(subdomain.errors).toEqual({ errors: { message: "enterValidSignInAddress" } });
      expect(subdomain.touched).toBe(true);
    });

    it("shows a refused email in a toast, as it names no field", async () => {
      importService.onePasswordSignInMethods.mockRejectedValue(
        importError("OnePasswordInvalidEmail"),
      );

      await runner.run(controls(), runNow);

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: undefined,
        message: "enterValidEmailOrUseDifferentImportMethod",
      });
    });

    it("never prompts when the user leaves during the lookup", async () => {
      let answer: (methods: { password: boolean; sso: boolean }) => void = () => undefined;
      importService.onePasswordSignInMethods.mockReturnValue(
        new Promise((resolve) => (answer = resolve)),
      );

      const outcome = runner.run(controls(), runNow);
      await flush();
      ui.leave();
      answer({ password: true, sso: false });

      await expect(outcome).resolves.toEqual({ kind: "cancelled" });
      expect(ui.stage().kind).toBe("idle");
    });

    it("shows a closed single sign-in window as such", async () => {
      importService.onePasswordSignInMethods.mockResolvedValue({ password: false, sso: true });
      importService.importOnePasswordSso.mockImplementation(async (request) => {
        ssoBrowser.login.mockRejectedValue(new OnePasswordSsoSignInClosedError());
        await request.ui.performSsoLogin("https://login", "onepassword://r");
        throw importError("OnePasswordCanceled");
      });

      await expect(runner.run(controls(), runNow)).resolves.toEqual({ kind: "cancelled" });

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: undefined,
        message: "onePasswordSsoSignInClosed",
      });
    });
  });

  describe("run: resuming after the location step handed the account back", () => {
    it("skips the lookup and asks again with the Secret Key kept and the refusal shown", async () => {
      void runner.run(controls(), runStaged, {
        secretKey: "kept",
        rejection: { field: "secretKey", message: "bad key" },
      });
      await flush();

      expect(importService.onePasswordSignInMethods).not.toHaveBeenCalled();
      expect(ui.stage()).toEqual({
        kind: "credentials",
        secretKey: "kept",
        rejection: { field: "secretKey", message: "bad key" },
      });
    });

    it("shows a refusal that names no field in a toast", async () => {
      void runner.run(controls(), runStaged, {
        secretKey: "kept",
        rejection: { message: "check your credentials" },
      });
      await flush();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: undefined,
        message: "check your credentials",
      });
      expect(ui.stage()).toEqual({ kind: "credentials", secretKey: "kept" });
    });
  });

  describe("runStaged", () => {
    const account = { email: "user@example.com", subdomain: "acme", domain: "Global" as const };
    const password = {
      kind: "onepassword" as const,
      account,
      signIn: { method: "password" as const, secretKey: "A3-KEY", password: "password" },
    };

    it("imports into the chosen location", async () => {
      importService.importOnePassword.mockResolvedValue(summary());
      const target = { id: "collection" } as never;

      const outcome = await runner.runStaged(password, "org-id" as never, target, true);

      expect(outcome).toEqual({ kind: "importedWithSdk", sdkSummary: summary().imported });
      expect(importService.importOnePassword).toHaveBeenCalledWith(
        expect.objectContaining({
          credentials: expect.objectContaining({ account_key: "A3-KEY", password: "password" }),
        }),
        "org-id",
        target,
        true,
      );
    });

    it("hands a refused Secret Key back to step 2 with it kept", async () => {
      importService.importOnePassword.mockRejectedValue(importError("OnePasswordInvalidSecretKey"));

      await expect(runner.runStaged(password, undefined, undefined, false)).rejects.toBeInstanceOf(
        ReturnedToOnePasswordStep,
      );

      expect(stagingService.returnToOnePasswordStep).toHaveBeenCalledWith({
        account,
        error: {
          screen: "credentials",
          secretKey: "A3-KEY",
          rejection: { field: "secretKey", message: "enterValidSecretKey" },
        },
      });
    });

    it("hands a refused sign-in address back to the account screen", async () => {
      importService.importOnePassword.mockRejectedValue(
        importError("OnePasswordInvalidSignInAddress"),
      );

      await expect(runner.runStaged(password, undefined, undefined, false)).rejects.toBeInstanceOf(
        ReturnedToOnePasswordStep,
      );

      expect(stagingService.returnToOnePasswordStep).toHaveBeenCalledWith({
        account,
        error: { screen: "account", field: "signInAddress", message: "enterValidSignInAddress" },
      });
    });

    it("stays on the step with a toast for a failure the user can't correct", async () => {
      importService.importOnePassword.mockRejectedValue(importError("OnePasswordNetwork"));

      await expect(
        runner.runStaged(password, undefined, undefined, false),
      ).resolves.toBeUndefined();

      expect(stagingService.returnToOnePasswordStep).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalled();
    });

    it("stays on the step without a message when the user cancels", async () => {
      importService.importOnePasswordSso.mockRejectedValue(importError("OnePasswordCanceled"));

      await expect(
        runner.runStaged(
          { kind: "onepassword", account, signIn: { method: "sso" } },
          undefined,
          undefined,
          false,
        ),
      ).resolves.toBeUndefined();

      expect(toastService.showToast).not.toHaveBeenCalled();
    });
  });
});
