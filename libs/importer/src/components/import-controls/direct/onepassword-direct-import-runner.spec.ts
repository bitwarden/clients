import { TestBed } from "@angular/core/testing";
import { FormControl } from "@angular/forms";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ToastService } from "@bitwarden/components";
import { ImportError } from "@bitwarden/sdk-internal";

import { OnePasswordSignInDomain } from "../../../sdk";
import {
  onePasswordHandle,
  openedOnePasswordAccount,
} from "../../../sdk/testing/opened-onepassword-account";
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
import { OnePasswordDirectImportRunner } from "./onepassword-direct-import-runner";
import { OnePasswordSubmitter } from "./onepassword-submitter";

// `isImportError` is a WASM call; tell SDK errors apart by name instead.
jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  isImportError: (error: unknown) => error instanceof Error && error.name === "ImportError",
}));

function importError(variant: ImportError["variant"]): ImportError {
  return Object.assign(new Error(variant), { name: "ImportError" as const, variant });
}

const imported = { ciphers: [{ type: 1, count: 2 }], folders: 1, collections: 0 };

/** Lets the pending promise chains run. */
const flush = () => new Promise((resolve) => setTimeout(resolve));

describe("OnePasswordDirectImportRunner", () => {
  let runner: OnePasswordDirectImportRunner;
  let ui: OnePasswordInlineAuthUi;
  let importService: MockProxy<ImportUpgradeServiceAbstraction>;
  let ssoBrowser: MockProxy<OnePasswordSsoBrowser>;
  let toastService: MockProxy<ToastService>;
  let logService: MockProxy<LogService>;
  let ssoSupported: boolean;
  let handle: ReturnType<typeof onePasswordHandle>;

  let email: FormControl<string | null>;
  let subdomain: FormControl<string | null>;
  let domain: FormControl<OnePasswordSignInDomain | null>;
  const controls = () => ({ email, subdomain, domain });

  const stage = jest.fn((staged: StagedImport): ImportOutcome => ({ kind: "staged" }) as never);
  const runNow = { stagesImport: false, stage };
  const runStaged = { stagesImport: true, stage };

  beforeEach(() => {
    importService = mock<ImportUpgradeServiceAbstraction>();
    ssoBrowser = mock<OnePasswordSsoBrowser>();
    toastService = mock<ToastService>();
    logService = mock<LogService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string, ...args: unknown[]) =>
      args.length > 0 ? `${key}:${args.join(",")}` : key,
    );
    ssoSupported = true;
    Object.defineProperty(ssoBrowser, "supported", { get: () => ssoSupported, configurable: true });
    handle = onePasswordHandle();
    importService.onePasswordSignInMethods.mockResolvedValue({ password: true, sso: false });
    importService.openOnePassword.mockImplementation(async () => openedOnePasswordAccount(handle));
    importService.openOnePasswordSso.mockImplementation(async () =>
      openedOnePasswordAccount(handle),
    );
    importService.submitOnePassword.mockResolvedValue(imported);
    stage.mockClear();

    TestBed.configureTestingModule({
      providers: [
        OnePasswordDirectImportRunner,
        OnePasswordSubmitter,
        OnePasswordInlineAuthUi,
        { provide: ImportUpgradeServiceAbstraction, useValue: importService },
        {
          provide: ImportStagingServiceAbstraction,
          useValue: mock<ImportStagingServiceAbstraction>(),
        },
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
    it("asks how the account signs in, then for the Secret Key and password, opens it and submits", async () => {
      const outcome = runner.run(controls(), runNow);
      await flush();
      expect(importService.onePasswordSignInMethods).toHaveBeenCalledWith("user@example.com", {
        subdomain: "acme",
        domain: "Europe",
      });
      expect(ui.stage()).toMatchObject({ kind: "credentials", secretKey: "" });
      await submitCredentials();

      await expect(outcome).resolves.toEqual({ kind: "importedWithSdk", sdkSummary: imported });
      expect(importService.openOnePassword).toHaveBeenCalledWith({
        credentials: {
          username: "user@example.com",
          password: "password",
          account_key: "A3-KEY",
          sign_in_address: { subdomain: "acme", domain: "Europe" },
        },
        twoFactorUi: ui.session.twoFactorUi,
      });
      expect(importService.submitOnePassword).toHaveBeenCalledWith(
        expect.anything(),
        undefined,
        undefined,
        false,
      );
      expect(stage).not.toHaveBeenCalled();
    });

    it("asks again after a refused Secret Key, keeping it and marking its field", async () => {
      importService.openOnePassword
        .mockRejectedValueOnce(importError("OnePasswordInvalidSecretKey"))
        .mockImplementation(async () => openedOnePasswordAccount(handle));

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
      importService.openOnePassword
        .mockRejectedValueOnce(importError("OnePasswordBadCredentials"))
        .mockImplementation(async () => openedOnePasswordAccount(handle));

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
      importService.openOnePassword.mockRejectedValue(importError("OnePasswordNetwork"));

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
      importService.openOnePassword.mockRejectedValue(
        Object.assign(importError("OnePasswordNetwork"), { message: "user@example.com" }),
      );

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();
      await outcome;

      expect(logService.error).toHaveBeenCalledWith("1Password importer error: OnePasswordNetwork");
    });

    it("treats a refusal behind the two-step code as a failure, not a wrong Secret Key", async () => {
      importService.openOnePassword.mockImplementation(async (request) => {
        void request.twoFactorUi.provideTotp(0);
        throw importError("OnePasswordBadCredentials");
      });

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();

      await expect(outcome).resolves.toEqual({ kind: "cancelled" });
      expect(toastService.showToast).toHaveBeenCalled();
    });

    it("goes back to the Secret Key and password with a toast once the SDK gives up on the code", async () => {
      importService.openOnePassword
        .mockImplementationOnce(async (request) => {
          void request.twoFactorUi.provideTotp(0);
          throw importError("OnePasswordTwoFactorFailed");
        })
        .mockImplementation(async () => openedOnePasswordAccount(handle));

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();
      await flush();

      expect(ui.stage()).toEqual({ kind: "credentials", secretKey: " A3-KEY " });
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: undefined,
        message: "onePasswordSsoTooManyWrongCodes",
      });
      await submitCredentials();
      await expect(outcome).resolves.toMatchObject({ kind: "importedWithSdk" });
    });

    it("stays silent when the code prompt ends because the user left", async () => {
      importService.openOnePassword.mockImplementation(async (request) => {
        const code = request.twoFactorUi.provideTotp(0);
        ui.leave();
        await code;
        throw importError("OnePasswordTwoFactorFailed");
      });

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();

      await expect(outcome).resolves.toEqual({ kind: "cancelled" });
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("does nothing when the user leaves while the account is opening", async () => {
      importService.openOnePassword.mockImplementation(async (request) => {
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

    it("frees the account and submits nothing when the user left as it finished opening", async () => {
      importService.openOnePassword.mockImplementation(async () => {
        ui.leave();
        return openedOnePasswordAccount(handle);
      });

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();

      await expect(outcome).resolves.toEqual({ kind: "cancelled" });
      expect(handle.free).toHaveBeenCalledTimes(1);
      expect(importService.submitOnePassword).not.toHaveBeenCalled();
    });

    it("shows a failed submit in a toast and frees an account the SDK never took", async () => {
      importService.submitOnePassword.mockRejectedValue(importError("OnePasswordNetwork"));

      const outcome = runner.run(controls(), runNow);
      await submitCredentials();

      await expect(outcome).resolves.toEqual({ kind: "cancelled" });
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: undefined,
        message: "onePasswordImportError",
      });
      expect(handle.free).toHaveBeenCalledTimes(1);
    });
  });

  describe("run: staging for the location step", () => {
    const account = { email: "user@example.com", subdomain: "acme", domain: "Europe" };

    it("signs in and stages the opened account, without submitting or keeping the credentials", async () => {
      const outcome = runner.run(controls(), runStaged);
      await submitCredentials();

      await expect(outcome).resolves.toEqual({ kind: "staged" });
      expect(importService.openOnePassword).toHaveBeenCalledTimes(1);
      expect(stage).toHaveBeenCalledWith({
        kind: "onepassword",
        account,
        opened: expect.objectContaining({ userId: "user-1" }),
      });
      expect(JSON.stringify(stage.mock.calls)).not.toContain("A3-KEY");
      expect(importService.submitOnePassword).not.toHaveBeenCalled();
    });

    it("signs a single sign-on account in on this step too, then stages it", async () => {
      importService.onePasswordSignInMethods.mockResolvedValue({ password: false, sso: true });

      const outcome = runner.run(controls(), runStaged);

      await expect(outcome).resolves.toEqual({ kind: "staged" });
      expect(importService.openOnePasswordSso).toHaveBeenCalledWith({
        credentials: {
          username: "user@example.com",
          sign_in_address: { subdomain: "acme", domain: "Europe" },
        },
        ui: ui.session.ssoUi,
      });
      expect(stage).toHaveBeenCalledWith(expect.objectContaining({ kind: "onepassword", account }));
      expect(importService.submitOnePassword).not.toHaveBeenCalled();
    });

    it("frees the account when the user left as it finished opening, and stages nothing", async () => {
      importService.openOnePasswordSso.mockImplementation(async () => {
        ui.leave();
        return openedOnePasswordAccount(handle);
      });
      importService.onePasswordSignInMethods.mockResolvedValue({ password: false, sso: true });

      await expect(runner.run(controls(), runStaged)).resolves.toEqual({ kind: "cancelled" });

      expect(stage).not.toHaveBeenCalled();
      expect(handle.free).toHaveBeenCalledTimes(1);
    });

    it("marks the email, and stages nothing, when 1Password refuses the account", async () => {
      importService.openOnePassword.mockRejectedValue(importError("OnePasswordUnsupported"));

      const outcome = runner.run(controls(), runStaged);
      await submitCredentials();

      await expect(outcome).resolves.toEqual({ kind: "cancelled" });
      expect(email.errors).toEqual({ errors: { message: "onePasswordUnsupportedSignIn" } });
      expect(stage).not.toHaveBeenCalled();
    });
  });

  describe("run: how the account signs in", () => {
    it("imports a single sign-on account through the identity provider", async () => {
      importService.onePasswordSignInMethods.mockResolvedValue({ password: false, sso: true });

      const outcome = await runner.run(controls(), runNow);

      expect(outcome).toMatchObject({ kind: "importedWithSdk" });
      expect(importService.openOnePasswordSso).toHaveBeenCalledWith({
        credentials: {
          username: "user@example.com",
          sign_in_address: { subdomain: "acme", domain: "Europe" },
        },
        ui: ui.session.ssoUi,
      });
      expect(importService.submitOnePassword).toHaveBeenCalledTimes(1);
    });

    it("prefers the password when the account offers both", async () => {
      importService.onePasswordSignInMethods.mockResolvedValue({ password: true, sso: true });

      void runner.run(controls(), runNow);
      await flush();

      expect(ui.stage().kind).toBe("credentials");
      expect(importService.openOnePasswordSso).not.toHaveBeenCalled();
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
      expect(importService.openOnePasswordSso).not.toHaveBeenCalled();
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
      importService.openOnePasswordSso.mockImplementation(async (request) => {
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
});
