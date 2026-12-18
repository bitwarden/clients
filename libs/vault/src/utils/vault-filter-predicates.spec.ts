import { CipherType } from "@bitwarden/common/vault/enums";
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { Fido2CredentialView } from "@bitwarden/common/vault/models/view/fido2-credential.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { SecureNoteView } from "@bitwarden/common/vault/models/view/secure-note.view";

import {
  PASSKEY_TYPE_FILTER,
  TYPE_SUBSETS,
  typeSubsetsOf,
  VaultTypeFilterValue,
} from "../components/vault-items-table/vault-items-table-filter-keys";

import {
  matchesFolder,
  matchesMyItems,
  matchesSharedFolder,
  matchesTypes,
  NO_FOLDER,
  typeValues,
} from "./vault-filter-predicates";

const buildCipher = ({
  collectionIds = [],
  folderId,
}: {
  collectionIds?: string[];
  folderId?: string;
}) => {
  const cipher = new CipherView();
  cipher.collectionIds = collectionIds;
  cipher.folderId = folderId;
  return cipher;
};

describe("matchesSharedFolder", () => {
  it.each<[string[] | undefined]>([[undefined], [[]]])(
    "matches everything for an unfiltered selection (%p)",
    (selection) => {
      expect(matchesSharedFolder(buildCipher({}), selection)).toBe(true);
    },
  );

  it("matches a cipher in any selected collection", () => {
    const selection = ["col1", "col2"];

    expect(matchesSharedFolder(buildCipher({ collectionIds: ["col3", "col2"] }), selection)).toBe(
      true,
    );
    expect(matchesSharedFolder(buildCipher({ collectionIds: ["col3"] }), selection)).toBe(false);
    expect(matchesSharedFolder(buildCipher({}), selection)).toBe(false);
  });

  it("matches each row against the same selection array", () => {
    const selection = ["col1"];
    const inSelection = buildCipher({ collectionIds: ["col1"] });
    const outOfSelection = buildCipher({ collectionIds: ["col2"] });

    expect(matchesSharedFolder(inSelection, selection)).toBe(true);
    expect(matchesSharedFolder(outOfSelection, selection)).toBe(false);
    expect(matchesSharedFolder(inSelection, selection)).toBe(true);
  });

  it("follows a new selection array rather than the previous one", () => {
    const cipher = buildCipher({ collectionIds: ["col1"] });

    expect(matchesSharedFolder(cipher, ["col1"])).toBe(true);
    expect(matchesSharedFolder(cipher, ["col2"])).toBe(false);
  });
});

describe("matchesFolder", () => {
  it.each<[string[] | undefined]>([[undefined], [[]]])(
    "matches everything for an unfiltered selection (%p)",
    (selection) => {
      expect(matchesFolder(buildCipher({ folderId: "folder1" }), selection)).toBe(true);
    },
  );

  it("matches a cipher in any selected folder", () => {
    const selection = ["folder1", "folder2"];

    expect(matchesFolder(buildCipher({ folderId: "folder2" }), selection)).toBe(true);
    expect(matchesFolder(buildCipher({ folderId: "folder3" }), selection)).toBe(false);
  });

  it("matches a cipher with no folder only when no folder is selected", () => {
    const cipher = buildCipher({});

    expect(matchesFolder(cipher, [NO_FOLDER])).toBe(true);
    expect(matchesFolder(cipher, ["folder1"])).toBe(false);
    expect(matchesFolder(buildCipher({ folderId: "folder1" }), [NO_FOLDER])).toBe(false);
  });
});

describe("matchesMyItems", () => {
  const inMyItems = buildCipher({ collectionIds: ["other", "myItems"] });
  const notInMyItems = buildCipher({ collectionIds: ["other"] });

  it("matches only ciphers in the My items collection when filtered", () => {
    expect(matchesMyItems(inMyItems, true, "myItems")).toBe(true);
    expect(matchesMyItems(notInMyItems, true, "myItems")).toBe(false);
    expect(matchesMyItems(buildCipher({}), true, "myItems")).toBe(false);
  });

  it.each([
    [false, "myItems"],
    [undefined, "myItems"],
    [true, undefined],
  ])("matches everything when myItems is %p and the collection id is %p", (myItems, id) => {
    expect(matchesMyItems(notInMyItems, myItems, id)).toBe(true);
  });
});

describe("TYPE_SUBSETS", () => {
  it("nests Passkey under Login, and nothing under the other types", () => {
    expect(typeSubsetsOf(CipherType.Login).map((subset) => subset.value)).toEqual([
      PASSKEY_TYPE_FILTER,
    ]);
    expect(typeSubsetsOf(CipherType.Card)).toEqual([]);
  });

  it("gives every subset its own value", () => {
    const values = TYPE_SUBSETS.map((subset) => subset.value);

    expect(new Set(values).size).toBe(values.length);
  });

  // The URL decodes an all-digit param to a number and `true`/`false` to a boolean, so a value of
  // that shape would come back as something else, or as a cipher type, from a saved link.
  it.each(TYPE_SUBSETS.map((subset) => [subset.value]))(
    "uses a value the URL restores as written (%s)",
    (value) => {
      expect(value).not.toMatch(/^-?\d+$/);
      expect(["true", "false"]).not.toContain(value);
    },
  );
});

describe("type filter", () => {
  const buildLogin = ({ password, passkey }: { password?: string; passkey: boolean }) => {
    const cipher = new CipherView();
    cipher.type = CipherType.Login;
    cipher.login = new LoginView();
    cipher.login.password = password;
    cipher.login.fido2Credentials = passkey ? [new Fido2CredentialView()] : [];
    return cipher;
  };

  const buildCard = () => {
    const cipher = new CipherView();
    cipher.type = CipherType.Card;
    cipher.card = new CardView();
    return cipher;
  };

  const buildNote = () => {
    const cipher = new CipherView();
    cipher.type = CipherType.SecureNote;
    cipher.secureNote = new SecureNoteView();
    return cipher;
  };

  const ciphers = {
    loginWithPasswordAndPasskey: buildLogin({ password: "hunter2", passkey: true }),
    standalonePasskey: buildLogin({ passkey: true }),
    loginWithoutPasskey: buildLogin({ password: "hunter2", passkey: false }),
    card: buildCard(),
    note: buildNote(),
  };
  type CipherKey = keyof typeof ciphers;

  /** The ciphers a selection passes, in the order of {@link ciphers}. */
  const passing = (selection: VaultTypeFilterValue[] | undefined): CipherKey[] =>
    (Object.keys(ciphers) as CipherKey[]).filter((key) => matchesTypes(ciphers[key], selection));

  describe("matchesTypes", () => {
    it.each<[VaultTypeFilterValue[] | undefined]>([[undefined], [[]]])(
      "matches everything for an unfiltered selection (%p)",
      (selection) => {
        expect(passing(selection)).toEqual(Object.keys(ciphers));
      },
    );

    it("matches every login for Logins alone, with or without a passkey", () => {
      expect(passing([CipherType.Login])).toEqual([
        "loginWithPasswordAndPasskey",
        "standalonePasskey",
        "loginWithoutPasskey",
      ]);
    });

    it("matches every login for Logins + Passkey, the selection a click on Logins makes", () => {
      expect(passing([CipherType.Login, PASSKEY_TYPE_FILTER])).toEqual([
        "loginWithPasswordAndPasskey",
        "standalonePasskey",
        "loginWithoutPasskey",
      ]);
    });

    it("matches only logins with a passkey for Passkey alone", () => {
      expect(passing([PASSKEY_TYPE_FILTER])).toEqual([
        "loginWithPasswordAndPasskey",
        "standalonePasskey",
      ]);
    });

    it("matches cards and logins with a passkey for Card + Passkey", () => {
      expect(passing([CipherType.Card, PASSKEY_TYPE_FILTER])).toEqual([
        "loginWithPasswordAndPasskey",
        "standalonePasskey",
        "card",
      ]);
    });

    it("matches only the selected type for another type", () => {
      expect(passing([CipherType.SecureNote])).toEqual(["note"]);
    });
  });

  describe("typeValues", () => {
    it("holds the type and the passkey value for a login with a password and a passkey", () => {
      expect(typeValues(ciphers.loginWithPasswordAndPasskey)).toEqual([
        CipherType.Login,
        PASSKEY_TYPE_FILTER,
      ]);
    });

    it("holds the type and the passkey value for a standalone passkey", () => {
      expect(typeValues(ciphers.standalonePasskey)).toEqual([
        CipherType.Login,
        PASSKEY_TYPE_FILTER,
      ]);
    });

    it("holds only the type for a login without a passkey", () => {
      expect(typeValues(ciphers.loginWithoutPasskey)).toEqual([CipherType.Login]);
    });

    it("holds only the type for other types", () => {
      expect(typeValues(ciphers.card)).toEqual([CipherType.Card]);
      expect(typeValues(ciphers.note)).toEqual([CipherType.SecureNote]);
    });

    it.each<[string, VaultTypeFilterValue[]]>([
      ["Logins", [CipherType.Login]],
      ["Passkey", [PASSKEY_TYPE_FILTER]],
      ["Logins + Passkey", [CipherType.Login, PASSKEY_TYPE_FILTER]],
      ["Card + Passkey", [CipherType.Card, PASSKEY_TYPE_FILTER]],
    ])("agrees with matchesTypes for %s", (_, selection) => {
      for (const cipher of Object.values(ciphers)) {
        const holdsSelected = typeValues(cipher).some((value) => selection.includes(value));
        expect(holdsSelected).toBe(matchesTypes(cipher, selection));
      }
    });
  });
});
