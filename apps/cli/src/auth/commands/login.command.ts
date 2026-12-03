// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import * as http from "http";

import { OptionValues } from "commander";
import * as inquirer from "inquirer";
import Separator from "inquirer/lib/objects/separator";
import { filter, firstValueFrom } from "rxjs";

import {
  LoginStrategyServiceAbstraction,
  PasswordLoginCredentials,
  SsoLoginCredentials,
  UserApiLoginCredentials,
  UserDecryptionOptionsServiceAbstraction,
} from "@bitwarden/auth/common";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import {
  isTwoFactorProviderType,
  TwoFactorProviderType,
} from "@bitwarden/common/auth/enums/two-factor-provider-type";
import { LogoutService } from "@bitwarden/common/auth/logout";
import { AuthResult } from "@bitwarden/common/auth/models/domain/auth-result";
import { ForceSetPasswordReason } from "@bitwarden/common/auth/models/domain/force-set-password-reason";
import { TokenTwoFactorRequest } from "@bitwarden/common/auth/models/request/identity-token/token-two-factor.request";
import { SsoUrlService } from "@bitwarden/common/auth/sso-login";
import { TwoFactorService, TwoFactorApiService } from "@bitwarden/common/auth/two-factor";
import { TwoFactorEmailLoginRequest } from "@bitwarden/common/auth/two-factor/request/two-factor-email-login.request";
import { ClientType } from "@bitwarden/common/enums";
import { EncryptedMigrator } from "@bitwarden/common/key-management/encrypted-migrator/encrypted-migrator.abstraction";
import { KeyConnectorService } from "@bitwarden/common/key-management/key-connector/abstractions/key-connector.service";
import { MasterPasswordServiceAbstraction } from "@bitwarden/common/key-management/master-password/abstractions/master-password.service.abstraction";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { UserFacingError } from "@bitwarden/common/platform/errors";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { UserId } from "@bitwarden/common/types/guid";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { PasswordGenerationServiceAbstraction } from "@bitwarden/generator-legacy";
// eslint-disable-next-line no-restricted-imports
import { CryptoFunctionService, SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { NodeUtils } from "@bitwarden/node/node-utils";
import { PureCrypto } from "@bitwarden/sdk-internal";

import { ConfirmKeyConnectorDomainCommand } from "../../key-management/confirm-key-connector-domain.command";
import { Response } from "../../models/response";
import { MessageResponse } from "../../models/response/message.response";
import { firstValueFromOrNull } from "../../utils";

export class LoginCommand {
  protected canInteract: boolean;
  protected clientSecret: string;
  protected email: string;

  private ssoRedirectUri: string = null;
  private options: OptionValues;

  constructor(
    protected loginStrategyService: LoginStrategyServiceAbstraction,
    protected authService: AuthService,
    protected twoFactorApiService: TwoFactorApiService,
    protected cryptoFunctionService: CryptoFunctionService,
    protected environmentService: EnvironmentService,
    protected passwordGenerationService: PasswordGenerationServiceAbstraction,
    protected platformUtilsService: PlatformUtilsService,
    protected accountService: AccountService,
    protected twoFactorService: TwoFactorService,
    protected syncService: SyncService,
    protected keyConnectorService: KeyConnectorService,
    protected logoutService: LogoutService,
    protected ssoUrlService: SsoUrlService,
    protected i18nService: I18nService,
    protected masterPasswordService: MasterPasswordServiceAbstraction,
    protected userDecryptionOptionsService: UserDecryptionOptionsServiceAbstraction,
    protected encryptedMigrator: EncryptedMigrator,
    protected organizationApiService: OrganizationApiServiceAbstraction,
    protected logService: LogService,
  ) {}

  async run(email: string, password: string, options: OptionValues) {
    this.options = options;
    this.email = email;

    this.canInteract = process.env.BW_NOINTERACTION !== "true";

    let ssoCodeVerifier: string = null;
    let ssoCode: string = null;
    let orgIdentifier: string = null;

    let clientId: string = null;
    let clientSecret: string = null;

    let selectedProvider: any = null;

    if (options.apikey != null) {
      const apiIdentifiers = await this.apiIdentifiers();
      clientId = apiIdentifiers.clientId;
      clientSecret = apiIdentifiers.clientSecret;
      if (clientId == null || clientId.trim() === "") {
        return Response.badRequest("client_id is required.");
      }
      if (clientSecret == null || clientSecret === "") {
        return Response.badRequest("client_secret is required.");
      }
    } else if (options.sso != null && this.canInteract) {
      // If the optional Org SSO Identifier isn't provided, the option value is `true`.
      const orgSsoIdentifier = options.sso === true ? null : options.sso;
      const ssoPromptData = await this.makeSsoPromptData();
      ssoCodeVerifier = ssoPromptData.ssoCodeVerifier;
      try {
        const ssoParams = await this.openSsoPrompt(
          ssoPromptData.codeChallenge,
          ssoPromptData.state,
          orgSsoIdentifier,
        );
        ssoCode = ssoParams.ssoCode;
        orgIdentifier = ssoParams.orgIdentifier;
      } catch {
        return Response.badRequest("Something went wrong. Try again.");
      }
    } else {
      if ((email == null || email === "") && this.canInteract) {
        const answer: inquirer.Answers = await inquirer.createPromptModule({
          output: process.stderr,
        })({
          type: "input",
          name: "email",
          message: "Email address:",
        });
        email = answer.email;
      }
      if (email == null || email.trim() === "") {
        return Response.badRequest("Email address is required.");
      }
      if (email.indexOf("@") === -1) {
        return Response.badRequest("Email address is invalid.");
      }
      this.email = email;

      if (password == null || password === "") {
        if (options.passwordfile) {
          password = await NodeUtils.readFirstLine(options.passwordfile);
        } else if (options.passwordenv && process.env[options.passwordenv]) {
          password = process.env[options.passwordenv];
        } else if (this.canInteract) {
          const answer: inquirer.Answers = await inquirer.createPromptModule({
            output: process.stderr,
          })({
            type: "password",
            name: "password",
            message: "Master password:",
          });
          password = answer.password;
        }
      }

      if (password == null || password === "") {
        return Response.badRequest("Master password is required.");
      }
    }

    let twoFactorToken: string = options.code;
    let twoFactorMethod: TwoFactorProviderType = null;
    try {
      if (options.method != null) {
        const parsed = parseInt(options.method, 10);
        if (isTwoFactorProviderType(parsed)) {
          twoFactorMethod = parsed;
        } else {
          return Response.error("Invalid two-step login method.");
        }
      }
      // FIXME: Remove when updating file. Eslint update
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
    } catch (e) {
      return Response.error("Invalid two-step login method.");
    }

    const twoFactor =
      twoFactorToken == null
        ? null
        : new TokenTwoFactorRequest(twoFactorMethod, twoFactorToken, false);

    try {
      await this.validatedParams();

      let response: AuthResult = null;
      if (clientId != null && clientSecret != null) {
        if (!clientId.startsWith("user")) {
          return Response.error("Invalid API Key; Organization API Key currently not supported");
        }
        try {
          response = await this.loginStrategyService.logIn(
            new UserApiLoginCredentials(clientId, clientSecret),
          );
        } catch (e) {
          // handle API key login failures
          // Handle invalid client error as server doesn't return a useful message
          if (
            e?.response?.error &&
            typeof e.response.error === "string" &&
            e.response.error === "invalid_client"
          ) {
            return Response.badRequest("client_id or client_secret is incorrect. Try again.");
          }
          // Pass error up to be handled by the outer catch block below
          throw e;
        }
      } else if (ssoCode != null && ssoCodeVerifier != null) {
        response = await this.loginStrategyService.logIn(
          new SsoLoginCredentials(
            ssoCode,
            ssoCodeVerifier,
            this.ssoRedirectUri,
            orgIdentifier,
            undefined, // email to look up 2FA token not required as CLI can't remember 2FA token
            twoFactor,
          ),
        );
      } else {
        response = await this.loginStrategyService.logIn(
          new PasswordLoginCredentials(email, password, twoFactor),
        );
      }

      // Begin Acting on initial AuthResult

      if (response.requiresEncryptionKeyMigration) {
        return Response.error(this.i18nService.t("legacyEncryptionUnsupported"));
      }

      // Opting for not checking feature flag since the server will not respond with
      // SsoOrganizationIdentifier if the feature flag is not enabled.
      if (response.requiresSso && this.canInteract) {
        const ssoPromptData = await this.makeSsoPromptData();
        ssoCodeVerifier = ssoPromptData.ssoCodeVerifier;
        try {
          const ssoParams = await this.openSsoPrompt(
            ssoPromptData.codeChallenge,
            ssoPromptData.state,
            response.ssoOrganizationIdentifier,
          );
          ssoCode = ssoParams.ssoCode;
          orgIdentifier = ssoParams.orgIdentifier;
          if (ssoCode != null && ssoCodeVerifier != null) {
            response = await this.loginStrategyService.logIn(
              new SsoLoginCredentials(
                ssoCode,
                ssoCodeVerifier,
                this.ssoRedirectUri,
                orgIdentifier,
                undefined, // email to look up 2FA token not required as CLI can't remember 2FA token
                twoFactor,
              ),
            );
          }
        } catch {
          return Response.badRequest("Something went wrong. Try again.");
        }
      }

      if (response.requiresTwoFactor) {
        const twoFactorProviders = await this.twoFactorService.getSupportedProviders(null);
        if (twoFactorProviders.length === 0) {
          return Response.badRequest("No providers available for this client.");
        }

        if (twoFactorMethod != null) {
          try {
            selectedProvider = twoFactorProviders.filter((p) => p.type === twoFactorMethod)[0];
            // FIXME: Remove when updating file. Eslint update
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
          } catch (e) {
            return Response.error("Invalid two-step login method.");
          }
        }

        if (selectedProvider == null) {
          if (twoFactorProviders.length === 1) {
            selectedProvider = twoFactorProviders[0];
          } else if (this.canInteract) {
            const twoFactorOptions: (string | Separator)[] = twoFactorProviders.map((p) => p.name);
            twoFactorOptions.push(new inquirer.Separator());
            twoFactorOptions.push("Cancel");
            const answer: inquirer.Answers = await inquirer.createPromptModule({
              output: process.stderr,
            })({
              type: "list",
              name: "method",
              message: "Two-step login method:",
              choices: twoFactorOptions,
            });
            const i = twoFactorOptions.indexOf(answer.method);
            if (i === twoFactorOptions.length - 1) {
              return Response.error("Login failed.");
            }
            selectedProvider = twoFactorProviders[i];
          }
          if (selectedProvider == null) {
            return Response.error("Login failed. No provider selected.");
          }
        }

        if (twoFactorToken == null && selectedProvider.type === TwoFactorProviderType.Email) {
          const emailReq = new TwoFactorEmailLoginRequest();
          emailReq.email = await this.loginStrategyService.getEmail();
          // if the user was logging in with SSO, we need to include the SSO session token
          if (response.ssoEmail2FaSessionToken != null) {
            emailReq.ssoEmail2FaSessionToken = response.ssoEmail2FaSessionToken;
          }
          emailReq.masterPasswordHash = await this.loginStrategyService.getMasterPasswordHash();
          await this.twoFactorApiService.postTwoFactorEmail(emailReq);
        }

        if (twoFactorToken == null) {
          if (this.canInteract) {
            const answer: inquirer.Answers = await inquirer.createPromptModule({
              output: process.stderr,
            })({
              type: "input",
              name: "token",
              message: "Two-step login code:",
            });
            twoFactorToken = answer.token;
          }
          if (twoFactorToken == null || twoFactorToken === "") {
            return Response.badRequest("Code is required.");
          }
        }

        response = await this.loginStrategyService.logInTwoFactor(
          new TokenTwoFactorRequest(selectedProvider.type, twoFactorToken),
        );
      }

      // Opting for not checking feature flag since the server will not respond with
      // requiresDeviceVerification if the feature flag is not enabled.
      if (response.requiresDeviceVerification) {
        let newDeviceToken: string = null;
        if (this.canInteract) {
          const answer: inquirer.Answers = await inquirer.createPromptModule({
            output: process.stderr,
          })({
            type: "input",
            name: "token",
            message: "New device verification required. Enter OTP sent to login email:",
          });
          newDeviceToken = answer.token;
        }
        if (newDeviceToken == null || newDeviceToken === "") {
          return Response.badRequest("Code is required.");
        }
        response = await this.loginStrategyService.logInNewDeviceVerification(newDeviceToken);
      }

      // We check response two factor again here since MFA could fail based on the logic on ln 226
      if (response.requiresTwoFactor) {
        return Response.error("Login failed.");
      }

      // If we are in the SSO flow and we got a successful login response (we are past rejection scenarios
      // and should always have a userId here), validate the SSO account has a decryption path the CLI supports.
      // This must be done here b/c we have 2 places we try to login with SSO above and neither has a
      // common handleSsoAuthnResult method to consoldiate this logic into (1. the normal SSO flow and
      // 2. the requiresSso automatic authentication flow)
      if (ssoCode != null && ssoCodeVerifier != null && response.userId) {
        await this.validateSsoUserHasCliSupportedDecryptionPath(response.userId);
      }

      // Check if Key Connector domain confirmation is required
      const domainConfirmation = await firstValueFrom(
        this.keyConnectorService.requiresDomainConfirmation$(response.userId),
      );
      if (domainConfirmation != null) {
        const command = new ConfirmKeyConnectorDomainCommand(
          response.userId,
          domainConfirmation.keyConnectorUrl,
          domainConfirmation.organizationSsoIdentifier,
          this.keyConnectorService,
          this.organizationApiService,
          this.logoutService,
          this.i18nService,
        );
        const confirmResponse = await command.run();
        if (!confirmResponse.success) {
          return confirmResponse;
        }
      }

      // Guard against race condition: active account and auth state observables may lag
      // behind state writes. Await them here to let state propagate before fullSync reads them.
      await firstValueFromOrNull(
        this.accountService.activeAccount$.pipe(
          filter((account) => account?.id === response.userId),
        ),
      );
      await firstValueFromOrNull(
        this.authService
          .authStatusFor$(response.userId)
          .pipe(filter((status) => status !== AuthenticationStatus.LoggedOut)),
      );

      // Run full sync before handling success response or password reset flows (to get Master Password Policies)
      await this.syncService.fullSync(true, { skipTokenRefresh: true });

      // If the user's password is out of compliance, log them out and direct them to the web app.
      if (clientId == null && clientSecret == null) {
        const forceSetPasswordReason = await firstValueFrom(
          this.masterPasswordService.forceSetPasswordReason$(response.userId),
        );

        if (forceSetPasswordReason === ForceSetPasswordReason.AdminForcePasswordReset) {
          await this.logoutService.logout(response.userId, "adminForcePasswordReset");
          return Response.error(
            "An organization administrator recently changed your master password. In order to access the vault, you must update your master password now via the web app. You have been logged out.",
          );
        } else if (forceSetPasswordReason === ForceSetPasswordReason.WeakMasterPassword) {
          await this.logoutService.logout(response.userId, "masterPasswordPolicyEnforcement");
          return Response.error(
            "Your master password does not meet one or more of your organization policies. In order to access the vault, you must update your master password now via the web app. You have been logged out.",
          );
        }
      }

      await this.encryptedMigrator.runMigrations(response.userId, password);

      return await this.handleSuccessResponse(response);
    } catch (e) {
      if (
        e instanceof ErrorResponse &&
        e.message === "Username or password is incorrect. Try again."
      ) {
        const env = await firstValueFrom(this.environmentService.environment$);
        const host = Utils.getHost(env.getWebVaultUrl());
        return Response.error(this.i18nService.t("invalidMasterPasswordConfirmEmailAndHost", host));
      }
      if (e instanceof UserFacingError) {
        // CLI error logs print to stderr, so keep the technical detail at debug level.
        this.logService.debug(`Login failed: ${e.message}`);
        return Response.error(this.i18nService.t(e.userMessageKey));
      }
      if (e instanceof ErrorResponse && e.statusCode === 429) {
        return Response.error(this.i18nService.t("tooManyAttemptsDesc"));
      }

      return Response.error(e);
    }
  }

  private async validatedParams() {
    await SdkLoadService.Ready;
    const key = SymmetricCryptoKey.fromSdk(PureCrypto.make_aes256_cbc_hmac_key());
    process.env.BW_SESSION = key.toBase64();
  }

  private async handleSuccessResponse(response: AuthResult): Promise<Response> {
    const usesKeyConnector = await this.keyConnectorService.getUsesKeyConnector(response.userId);

    if (
      (this.options.sso != null || this.options.apikey != null) &&
      this.canInteract &&
      !usesKeyConnector
    ) {
      const res = new MessageResponse(
        "You are logged in!",
        "\n" + "To unlock your vault, use the `unlock` command. ex:\n" + "$ bw unlock",
      );
      return Response.success(res);
    }

    const res = new MessageResponse(
      "You are logged in!",
      "\n" +
        "To unlock your vault, set your session key to the `BW_SESSION` environment variable. ex:\n" +
        '$ export BW_SESSION="' +
        process.env.BW_SESSION +
        '"\n' +
        '> $env:BW_SESSION="' +
        process.env.BW_SESSION +
        '"\n\n' +
        "You can also pass the session key to any command with the `--session` option. ex:\n" +
        "$ bw list items --session " +
        process.env.BW_SESSION,
    );
    res.raw = process.env.BW_SESSION;
    return Response.success(res);
  }

  private async apiClientId(): Promise<string> {
    let clientId: string = null;

    const storedClientId: string = process.env.BW_CLIENTID;
    if (storedClientId == null) {
      if (this.canInteract) {
        const answer: inquirer.Answers = await inquirer.createPromptModule({
          output: process.stderr,
        })({
          type: "input",
          name: "clientId",
          message: "client_id:",
        });
        clientId = answer.clientId;
      } else {
        clientId = null;
      }
    } else {
      clientId = storedClientId;
    }

    return clientId;
  }

  private async apiClientSecret(isAdditionalAuthentication = false): Promise<string> {
    const additionalAuthenticationMessage = "Additional authentication required.\nAPI key ";
    let clientSecret: string = null;

    const storedClientSecret: string = this.clientSecret || process.env.BW_CLIENTSECRET;
    if (storedClientSecret == null) {
      if (this.canInteract) {
        const answer: inquirer.Answers = await inquirer.createPromptModule({
          output: process.stderr,
        })({
          type: "input",
          name: "clientSecret",
          message:
            (isAdditionalAuthentication ? additionalAuthenticationMessage : "") + "client_secret:",
        });
        clientSecret = answer.clientSecret;
      } else {
        clientSecret = null;
      }
    } else {
      clientSecret = storedClientSecret;
    }

    return clientSecret;
  }

  private async apiIdentifiers(): Promise<{ clientId: string; clientSecret: string }> {
    return {
      clientId: await this.apiClientId(),
      clientSecret: await this.apiClientSecret(),
    };
  }

  /// Generate SSO prompt data: code verifier, code challenge, and state
  private async makeSsoPromptData(): Promise<{
    ssoCodeVerifier: string;
    codeChallenge: string;
    state: string;
  }> {
    const passwordOptions: any = {
      type: "password",
      length: 64,
      uppercase: true,
      lowercase: true,
      numbers: true,
      special: false,
    };
    const state = await this.passwordGenerationService.generatePassword(passwordOptions);
    const ssoCodeVerifier = await this.passwordGenerationService.generatePassword(passwordOptions);
    const codeVerifierHash = await this.cryptoFunctionService.hash(ssoCodeVerifier, "sha256");
    const codeChallenge = Utils.fromArrayToUrlB64(codeVerifierHash);
    return { ssoCodeVerifier, codeChallenge, state };
  }

  private async openSsoPrompt(
    codeChallenge: string,
    state: string,
    orgSsoIdentifier: string,
  ): Promise<{ ssoCode: string; orgIdentifier: string }> {
    const env = await firstValueFrom(this.environmentService.environment$);

    return new Promise((resolve, reject) => {
      const callbackServer = http.createServer((req, res) => {
        const urlString = "http://localhost" + req.url;
        const url = new URL(urlString);
        const code = url.searchParams.get("code");
        const receivedState = url.searchParams.get("state");
        const orgIdentifier = this.getOrgIdentifierFromState(receivedState);
        res.setHeader("Content-Type", "text/html");
        if (code != null && receivedState != null && this.checkState(receivedState, state)) {
          res.writeHead(200);
          res.end(
            "<html><head><title>Success | Bitwarden CLI</title></head><body>" +
              "<h1>Successfully authenticated with the Bitwarden CLI</h1>" +
              "<p>You may now close this tab and return to the terminal.</p>" +
              "</body></html>",
          );
          callbackServer.close(() =>
            resolve({
              ssoCode: code,
              orgIdentifier: orgIdentifier,
            }),
          );
        } else {
          res.writeHead(400);
          res.end(
            "<html><head><title>Failed | Bitwarden CLI</title></head><body>" +
              "<h1>Something went wrong logging into the Bitwarden CLI</h1>" +
              "<p>You may now close this tab and return to the terminal.</p>" +
              "</body></html>",
          );
          callbackServer.close(() => reject());
        }
      });
      let foundPort = false;
      const webUrl = env.getWebVaultUrl();
      for (let port = 8065; port <= 8070; port++) {
        try {
          this.ssoRedirectUri = "http://localhost:" + port;
          callbackServer.listen(port, "localhost", () => {
            const webAppSsoUrl = this.ssoUrlService.buildSsoUrl(
              webUrl,
              ClientType.Cli,
              this.ssoRedirectUri,
              state,
              codeChallenge,
              null,
              orgSsoIdentifier,
            );
            this.platformUtilsService.launchUri(webAppSsoUrl);
          });
          foundPort = true;
          break;
        } catch {
          // Ignore error since we run the same command up to 5 times.
        }
      }
      if (!foundPort) {
        reject();
      }
    });
  }

  private getOrgIdentifierFromState(state: string): string {
    if (state === null || state === undefined) {
      return null;
    }

    const stateSplit = state.split("_identifier=");
    return stateSplit.length > 1 ? stateSplit[1] : null;
  }

  private checkState(state: string, checkState: string): boolean {
    if (state === null || state === undefined) {
      return false;
    }
    if (checkState === null || checkState === undefined) {
      return false;
    }

    const stateSplit = state.split("_identifier=");
    const checkStateSplit = checkState.split("_identifier=");
    return stateSplit[0] === checkStateSplit[0];
  }

  /**
   * Validate that an SSO user has a decryption path the CLI supports.
   *
   * The CLI can decrypt via master password or Key Connector. If neither is available,
   * throw with the most specific remediation for the user's state:
   *  - Trusted Device Encryption configured — not supported (CLI lacks persistent device key storage).
   *  - WebAuthn PRF passkey configured — not supported (CLI has no WebAuthn platform).
   *  - MP-encryption org with no MP set — user JIT provisioned but never completed setup.
   * @param userId
   * @returns void
   */
  private async validateSsoUserHasCliSupportedDecryptionPath(userId: UserId): Promise<void> {
    const userDecryptionOptions = await firstValueFrom(
      this.userDecryptionOptionsService.userDecryptionOptionsById$(userId),
    );

    if (userDecryptionOptions.hasMasterPassword || userDecryptionOptions.keyConnectorOption) {
      return;
    }

    await this.logoutService.logout(userId, "noUnlockOptionsAvailable");

    if (userDecryptionOptions.trustedDeviceOption) {
      throw Response.error(
        "The CLI does not support SSO login for accounts using trusted device encryption." +
          " Log in through the web vault, desktop app, or browser extension.",
      );
    }

    // Currently unreachable via SSO — the server only populates PRF options through
    // the WebAuthn-grant login — but kept as defense-in-depth in case that changes.
    if (userDecryptionOptions.webAuthnPrfOptions) {
      throw Response.error(
        "The CLI does not support SSO login for accounts using PRF passkey decryption." +
          " Log in through the web vault or browser extension.",
      );
    }

    // Invariant: no MP, no KC, no TDE, no PRF. MP is the intended decryption method
    // for the user's org but they haven't set an MP yet — JIT'd into an
    // MP-encryption org without completing setup.
    throw Response.error(
      "In order to log in with SSO from the CLI, you must first log in" +
        " through the web vault, the desktop, or the extension to set your master password.",
    );
  }
}
