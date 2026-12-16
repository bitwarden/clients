import {
  AUTOTYPE_PAIRING_DATA_SCHEMA_VERSION,
  AutotypePairingData,
} from "@bitwarden/common/desktop-native/models/autotype-pairing-data";
import { DesktopAutotypePairingUri } from "@bitwarden/common/desktop-native/models/desktop-autotype-pairing-uri";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";

import { FocusedApp, findAutotypeLogin, isPairedApp } from "./autotype-matching";

const focusedApp: FocusedApp = { name: "Notepad", path: "%WINDIR%\\notepad.exe" };

// A pairing URI for the focused app, unless the options say otherwise
function pairing(
  options: { name?: string; path?: string; timestamp?: number; packagingType?: string } = {},
): string {
  const data: AutotypePairingData = {
    metadata: {
      schemaVersion: { ...AUTOTYPE_PAIRING_DATA_SCHEMA_VERSION },
      pairingTimestamp: options.timestamp ?? 1_000,
    },
    appData: {
      name: options.name ?? focusedApp.name,
      normalizedPath: options.path ?? focusedApp.path,
    },
    clientData: { packagingType: options.packagingType ?? "windows-exe" },
  };
  return new DesktopAutotypePairingUri(DesktopAutotypePairingUri.CurrentVersion, data).toString();
}

type LoginOptions = {
  id?: string;
  type?: CipherType;
  uris?: string[];
  username?: string | undefined;
  password?: string | undefined;
  reprompt?: CipherRepromptType;
  viewPassword?: boolean;
  deleted?: boolean;
  archived?: boolean;
  created?: Date | undefined;
};

// An eligible login paired with the focused app, unless the options say otherwise
function login(options: LoginOptions = {}): CipherView {
  const cipher = new CipherView();
  cipher.id = options.id ?? "id-1";
  cipher.type = options.type ?? CipherType.Login;
  cipher.reprompt = options.reprompt ?? CipherRepromptType.None;
  cipher.viewPassword = options.viewPassword ?? true;
  cipher.deletedDate = options.deleted ? new Date("2026-02-01") : undefined;
  cipher.archivedDate = options.archived ? new Date("2026-02-01") : undefined;
  cipher.creationDate = ("created" in options ? options.created : new Date("2026-01-01"))!;
  cipher.login = new LoginView();
  cipher.login.username = "username" in options ? options.username : "user";
  cipher.login.password = "password" in options ? options.password : "secret";
  cipher.login.uris = (options.uris ?? [pairing()]).map((uri) => {
    const loginUri = new LoginUriView();
    loginUri.uri = uri;
    return loginUri;
  });
  return cipher;
}

describe("isPairedApp", () => {
  const paired = (name: string, normalizedPath: string) => ({ name, normalizedPath });

  it("matches the same name and path", () => {
    expect(isPairedApp(paired("Notepad", "%WINDIR%\\notepad.exe"), focusedApp)).toBe(true);
  });

  it("matches a path that differs only in case", () => {
    expect(isPairedApp(paired("Notepad", "%windir%\\NOTEPAD.EXE"), focusedApp)).toBe(true);
  });

  it.each([
    ["a name that differs in case", paired("notepad", "%WINDIR%\\notepad.exe")],
    ["a different name", paired("Notepad++", "%WINDIR%\\notepad.exe")],
    ["a different path", paired("Notepad", "%WINDIR%\\system32\\notepad.exe")],
    ["a path that only starts the same", paired("Notepad", "%WINDIR%\\notepad")],
    ["a path with extra whitespace", paired("Notepad", " %WINDIR%\\notepad.exe")],
    ["a name with extra whitespace", paired("Notepad ", "%WINDIR%\\notepad.exe")],
  ])("doesn't match %s", (_, pairedApp) => {
    expect(isPairedApp(pairedApp, focusedApp)).toBe(false);
  });

  it("doesn't match paths that only become equal through a case mapping that changes length", () => {
    // "ß".toUpperCase() is "SS", but Windows treats these as different files
    const app = { name: "App", path: "C:\\Straße\\app.exe" };

    expect(isPairedApp(paired("App", "C:\\STRASSE\\app.exe"), app)).toBe(false);
  });

  it("doesn't match same-length paths that only upper-case to the same text as a whole", () => {
    // Both upper-case to "SSS", but they're different folders to Windows
    const app = { name: "App", path: "C:\\ßs\\app.exe" };

    expect(isPairedApp(paired("App", "C:\\sß\\app.exe"), app)).toBe(false);
  });
});

describe("findAutotypeLogin", () => {
  it("finds the login paired with the focused app", () => {
    const paired = login({ id: "paired" });

    const { login: found } = findAutotypeLogin([login({ uris: [] }), paired], focusedApp);

    expect(found).toBe(paired);
  });

  it("finds nothing when no login is paired with the focused app", () => {
    const { login: found, counts } = findAutotypeLogin(
      [login({ uris: [pairing({ name: "Other app" })] }), login({ uris: ["https://example.com"] })],
      focusedApp,
    );

    expect(found).toBeUndefined();
    expect(counts.matchingLogins).toBe(0);
  });

  it("finds nothing in an empty vault", () => {
    expect(findAutotypeLogin([], focusedApp).login).toBeUndefined();
  });

  describe("eligible logins", () => {
    it.each<[string, LoginOptions, string]>([
      ["a card, even with a pairing", { type: CipherType.Card }, "notALogin"],
      ["a secure note, even with a pairing", { type: CipherType.SecureNote }, "notALogin"],
      ["a deleted login", { deleted: true }, "deletedOrArchived"],
      ["an archived login", { archived: true }, "deletedOrArchived"],
      [
        "a login that asks for the master password",
        { reprompt: CipherRepromptType.Password },
        "reprompt",
      ],
      ["a login whose password is hidden", { viewPassword: false }, "hiddenPassword"],
      ["a login without a username", { username: undefined }, "incomplete"],
      ["a login with an empty username", { username: "" }, "incomplete"],
      ["a login without a password", { password: undefined }, "incomplete"],
      ["a login with an empty password", { password: "" }, "incomplete"],
    ])("skips %s", (_, options, reason) => {
      const { login: found, counts } = findAutotypeLogin([login(options)], focusedApp);

      expect(found).toBeUndefined();
      expect(counts.skipped).toEqual(expect.objectContaining({ [reason]: 1 }));
      expect(counts.eligible).toBe(0);
    });

    it("uses the next-oldest eligible login when the oldest isn't eligible", () => {
      const oldestButDeleted = login({ id: "a", deleted: true, uris: [pairing({ timestamp: 1 })] });
      const eligible = login({ id: "b", uris: [pairing({ timestamp: 2 })] });

      const { login: found } = findAutotypeLogin([oldestButDeleted, eligible], focusedApp);

      expect(found).toBe(eligible);
    });
  });

  describe("pairings", () => {
    it("picks the login with the oldest pairing", () => {
      const newer = login({ id: "a", uris: [pairing({ timestamp: 300 })] });
      const oldest = login({ id: "b", uris: [pairing({ timestamp: 100 })] });
      const middle = login({ id: "c", uris: [pairing({ timestamp: 200 })] });

      const { login: found, counts } = findAutotypeLogin([newer, oldest, middle], focusedApp);

      expect(found).toBe(oldest);
      expect(counts.tieBroken).toBe(false);
    });

    it("uses a login's oldest pairing with the focused app", () => {
      const twoPairings = login({
        id: "a",
        uris: [pairing({ timestamp: 500 }), pairing({ timestamp: 50 })],
      });
      const onePairing = login({ id: "b", uris: [pairing({ timestamp: 100 })] });

      const { login: found } = findAutotypeLogin([onePairing, twoPairings], focusedApp);

      expect(found).toBe(twoPairings);
    });

    it("ignores an older pairing with another app", () => {
      const pairedElsewhereFirst = login({
        id: "a",
        uris: [pairing({ name: "Other app", timestamp: 1 }), pairing({ timestamp: 500 })],
      });
      const pairedHereFirst = login({ id: "b", uris: [pairing({ timestamp: 100 })] });

      const { login: found } = findAutotypeLogin(
        [pairedElsewhereFirst, pairedHereFirst],
        focusedApp,
      );

      expect(found).toBe(pairedHereFirst);
    });

    it("matches a pairing whose path differs only in case", () => {
      const paired = login({ uris: [pairing({ path: "%windir%\\NOTEPAD.EXE" })] });

      expect(findAutotypeLogin([paired], focusedApp).login).toBe(paired);
    });

    it.each([
      ["a malformed pairing", "desktopapp://autotype?version=1.0.0&data=not-json"],
      ["a pairing of an unsupported version", "desktopapp://autotype?version=2.0.0&data=e30"],
      ["a bare desktop app URI", "desktopapp://"],
    ])("skips and counts %s", (_, uri) => {
      const { login: found, counts } = findAutotypeLogin([login({ uris: [uri] })], focusedApp);

      expect(found).toBeUndefined();
      expect(counts.invalidPairings).toBe(1);
    });

    it("skips and counts a pairing made by an unknown client packaging", () => {
      const { login: found, counts } = findAutotypeLogin(
        [login({ uris: [pairing({ packagingType: "windows-future" })] })],
        focusedApp,
      );

      expect(found).toBeUndefined();
      expect(counts.unknownPackaging).toBe(1);
    });

    it.each(["windows-exe", "windows-msix"])(
      "accepts a pairing made by the known packaging %s",
      (packagingType) => {
        const paired = login({ uris: [pairing({ packagingType })] });

        expect(findAutotypeLogin([paired], focusedApp).login).toBe(paired);
      },
    );

    it("ignores website URIs", () => {
      const paired = login({ uris: ["https://notepad.example", pairing()] });

      const { login: found, counts } = findAutotypeLogin([paired], focusedApp);

      expect(found).toBe(paired);
      expect(counts.invalidPairings).toBe(0);
    });
  });

  describe("ties", () => {
    it("picks the login created first when two have the same oldest pairing", () => {
      const clone = login({ id: "a", created: new Date("2026-03-01") });
      const original = login({ id: "b", created: new Date("2026-01-01") });

      const { login: found, counts } = findAutotypeLogin([clone, original], focusedApp);

      expect(found).toBe(original);
      expect(counts.tieBroken).toBe(true);
    });

    it("picks the lower cipher ID when the creation dates match too", () => {
      const created = new Date("2026-01-01");
      const higher = login({ id: "b", created });
      const lower = login({ id: "a", created });

      expect(findAutotypeLogin([higher, lower], focusedApp).login).toBe(lower);
      expect(findAutotypeLogin([lower, higher], focusedApp).login).toBe(lower);
    });

    it("puts a login without a creation date after one with a creation date", () => {
      const noDate = login({ id: "a", created: undefined });
      const dated = login({ id: "b", created: new Date("2026-06-01") });

      expect(findAutotypeLogin([noDate, dated], focusedApp).login).toBe(dated);
    });
  });

  it("counts every step", () => {
    const { counts } = findAutotypeLogin(
      [
        login({ id: "a", uris: [pairing({ timestamp: 10 }), pairing({ timestamp: 20 })] }),
        login({ id: "b", uris: [pairing({ timestamp: 30 }), "desktopapp://broken"] }),
        login({ id: "c", uris: [pairing({ packagingType: "unknown" })] }),
        login({ id: "d", uris: [pairing({ name: "Other app" })] }),
        login({ id: "e", type: CipherType.Card }),
        login({ id: "f", deleted: true }),
        login({ id: "g", reprompt: CipherRepromptType.Password }),
        login({ id: "h", viewPassword: false }),
        login({ id: "i", password: "" }),
      ],
      focusedApp,
    );

    expect(counts).toEqual({
      items: 9,
      eligible: 4,
      skipped: {
        notALogin: 1,
        deletedOrArchived: 1,
        reprompt: 1,
        hiddenPassword: 1,
        incomplete: 1,
      },
      pairings: 3,
      matchingLogins: 2,
      invalidPairings: 1,
      unknownPackaging: 1,
      tieBroken: false,
    });
  });
});
