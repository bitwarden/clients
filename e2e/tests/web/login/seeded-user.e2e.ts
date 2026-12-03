import { randomUUID } from "node:crypto";

import { browser, expect } from "@wdio/globals";

import { clientAccounts } from "../../../src/accounts";
import { logInToWebVault } from "../../../src/login";
import { poll } from "../../../src/poll";
import { usePlay } from "../../../src/seeder/fixtures";
import { seededAccount, SingleUserScene } from "../../../src/seeder/scenes/single-user.scene";
import { useFreshSession } from "../../../src/web/fixtures";

const VAULT_URL = /#\/vault/;

describe("seeded user login", () => {
  useFreshSession();
  const seeding = usePlay();

  it("logs into the vault as a user seeded for the test", async () => {
    // Given a user who exists only for this test
    const user = await seeding.play.scene(
      new SingleUserScene({ email: "seeded-user@example.com", password: randomUUID() }),
    );

    const account = seededAccount(user);

    // When the user logs in with their master password
    await logInToWebVault(browser, account);

    // Then the user should land on their own vault
    await expect(browser).toHaveUrl(expect.stringMatching(VAULT_URL));
    await poll(
      () => clientAccounts(browser),
      (accounts) =>
        accounts.some(({ email, status }) => email === account.email && status === "Unlocked"),
      { message: "the client to list the seeded user as unlocked" },
    );
  });
});
