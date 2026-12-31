import { set_test_encrypted_migrator_scheduler, TestMigration } from "@bitwarden/sdk-internal";

import { EncryptedMigratorCapability } from "./encrypted-migrator";

jest.mock("@bitwarden/sdk-internal", () => ({
  set_test_encrypted_migrator_scheduler: jest.fn(),
}));

describe("EncryptedMigratorCapability", () => {
  const setScheduler = jest.mocked(set_test_encrypted_migrator_scheduler);

  let sut: EncryptedMigratorCapability;

  beforeEach(() => {
    setScheduler.mockReset();
    sut = new EncryptedMigratorCapability();
  });

  it("disables the migrations with a migration that is never needed", async () => {
    sut.disable();

    expect(setScheduler).toHaveBeenCalledTimes(1);
    const [migration] = setScheduler.mock.calls[0];
    await expect((migration as TestMigration).needs_migration()).resolves.toBe("NotNeeded");
  });

  it("enables every migration after the given delay", () => {
    sut.enable(1_000);

    expect(setScheduler).toHaveBeenCalledWith(undefined, 1_000);
  });
});
