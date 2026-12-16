import { Utils } from "@bitwarden/common/platform/misc/utils";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { BankAccountView } from "@bitwarden/common/vault/models/view/bank-account.view";
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { DriversLicenseView } from "@bitwarden/common/vault/models/view/drivers-license.view";
import { Fido2CredentialView } from "@bitwarden/common/vault/models/view/fido2-credential.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { IdentityView } from "@bitwarden/common/vault/models/view/identity.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { PassportView } from "@bitwarden/common/vault/models/view/passport.view";
import { PasswordHistoryView } from "@bitwarden/common/vault/models/view/password-history.view";
import { SshKeyView } from "@bitwarden/common/vault/models/view/ssh-key.view";

import {
  AgentSecretLeakError,
  assertNoSecrets,
  cipherSecrets,
  sendSecrets,
} from "./agent-secret-scan";

/**
 * Each secret slot holds a distinct sentinel. A projection that copies a slot it should not
 * puts the sentinel into the serialized result, and the assertions below fail.
 */
export const S = {
  password: "SENTINEL-login-password",
  totp: "SENTINEL-login-totp-seed",
  notes: "SENTINEL-notes-text",
  hiddenField: "SENTINEL-hidden-field",
  textField: "SENTINEL-text-field-value",
  history: "SENTINEL-old-password",
  cardNumber: "SENTINEL-4111111111111111",
  cardCode: "SENTINEL-cvv-987",
  ssn: "SENTINEL-ssn-000-00-0000",
  idPassport: "SENTINEL-identity-passport",
  idLicense: "SENTINEL-identity-license",
  privateKey: "SENTINEL-ssh-private-key",
  account: "SENTINEL-bank-account",
  routing: "SENTINEL-bank-routing",
  pin: "SENTINEL-bank-pin",
  iban: "SENTINEL-bank-iban",
  passportNumber: "SENTINEL-passport-number",
  nationalId: "SENTINEL-national-id",
  licenseNumber: "SENTINEL-license-number",
  sendText: "SENTINEL-send-text",
  sendNotes: "SENTINEL-send-notes",
  sendPassword: "SENTINEL-send-password",
  sendAccessId: "SENTINEL-send-access-id",
  sendKey: Utils.fromArrayToUrlB64(new TextEncoder().encode("SENTINEL-send-key")),
  sendUrl: `https://vault.example.com/#/send/SENTINEL-send-access-id/${Utils.fromArrayToUrlB64(new TextEncoder().encode("SENTINEL-send-key"))}`,
  passkey: "SENTINEL-passkey-private-key",
};

function base(type: CipherType, id: string): CipherView {
  const cipher = new CipherView();
  cipher.id = id;
  cipher.type = type;
  cipher.name = `item ${id}`;
  cipher.notes = S.notes;
  cipher.favorite = true;
  cipher.revisionDate = new Date("2025-01-02T03:04:05Z");
  const hidden = new FieldView();
  hidden.name = "api token";
  hidden.value = S.hiddenField;
  hidden.type = FieldType.Hidden;
  const text = new FieldView();
  text.name = "pet";
  text.value = S.textField;
  cipher.fields = [hidden, text];
  const old = new PasswordHistoryView();
  old.password = S.history;
  cipher.passwordHistory = [old];
  return cipher;
}

export function allCiphers(): CipherView[] {
  const login = base(CipherType.Login, "login");
  login.login = new LoginView();
  login.login.username = "jane.doe@example.com";
  login.login.password = S.password;
  login.login.totp = S.totp;
  const passkey = new Fido2CredentialView();
  passkey.keyValue = S.passkey;
  passkey.rpId = "example.com";
  login.login.fido2Credentials = [passkey];
  const uri = new LoginUriView();
  uri.uri = "https://example.com/path?token=abc";
  login.login.uris = [uri];

  const note = base(CipherType.SecureNote, "note");

  const card = base(CipherType.Card, "card");
  card.card = new CardView();
  card.card.brand = "Visa";
  card.card.number = S.cardNumber;
  card.card.code = S.cardCode;
  card.card.expMonth = "11";
  card.card.expYear = "2031";

  const identity = base(CipherType.Identity, "identity");
  identity.identity = new IdentityView();
  identity.identity.firstName = "Jane";
  identity.identity.lastName = "Doe";
  identity.identity.ssn = S.ssn;
  identity.identity.passportNumber = S.idPassport;
  identity.identity.licenseNumber = S.idLicense;

  const ssh = base(CipherType.SshKey, "ssh");
  ssh.sshKey = new SshKeyView();
  ssh.sshKey.privateKey = S.privateKey;
  ssh.sshKey.publicKey = "ssh-ed25519 AAAA";
  ssh.sshKey.keyFingerprint = "SHA256:abc";

  const bank = base(CipherType.BankAccount, "bank");
  bank.bankAccount = new BankAccountView();
  bank.bankAccount.accountNumber = S.account;
  bank.bankAccount.routingNumber = S.routing;
  bank.bankAccount.pin = S.pin;
  bank.bankAccount.iban = S.iban;
  bank.bankAccount.branchNumber = "BRANCH-0042";
  bank.bankAccount.swiftCode = "SWIFTXX1";

  const passport = base(CipherType.Passport, "passport");
  passport.passport = new PassportView();
  passport.passport.passportNumber = S.passportNumber;
  passport.passport.nationalIdentificationNumber = S.nationalId;

  const license = base(CipherType.DriversLicense, "license");
  license.driversLicense = new DriversLicenseView();
  license.driversLicense.licenseNumber = S.licenseNumber;

  return [login, note, card, identity, ssh, bank, passport, license];
}

export function sendWithSentinels(): SendView {
  const send = new SendView();
  send.id = "send-1";
  send.accessId = S.sendAccessId;
  send.key = Utils.fromUrlB64ToArray(S.sendKey);
  send.name = "Quarterly figures";
  send.type = SendType.Text;
  send.text.text = S.sendText;
  send.notes = S.sendNotes;
  send.password = S.sendPassword;
  send.authType = AuthType.Password;
  send.revisionDate = new Date("2025-01-02T03:04:05Z");
  return send;
}

export const SENTINELS = Object.values(S);

/**
 * Runs everything a handler put in front of the user or the agent (tool result, toast text, log
 * lines, dialog summaries) through the sentinel check and the production scan. Handler specs
 * seed the vault from allCiphers() and sendWithSentinels() and pass every surface here.
 */
export function assertSurfacesLeakNothing(surfaces: string[]): void {
  const candidates = [...allCiphers().flatMap(cipherSecrets), ...sendSecrets(sendWithSentinels())];
  for (const surface of surfaces) {
    for (const sentinel of SENTINELS) {
      if (surface.includes(sentinel)) {
        throw new Error(`surface leaks ${sentinel}`);
      }
    }
    assertNoSecrets(surface, candidates);
  }
}

export { AgentSecretLeakError };
