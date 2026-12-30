import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserId } from "@bitwarden/common/types/guid";

import { ActivityCapability } from "./activity";

describe("ActivityCapability", () => {
  const userId = "11111111-1111-4111-8111-111111111111" as UserId;
  const otherUserId = "22222222-2222-4222-8222-222222222222" as UserId;

  let accountService: ReturnType<typeof mock<AccountService>>;
  let sut: ActivityCapability;

  beforeEach(() => {
    accountService = mock<AccountService>();
    sut = new ActivityCapability(accountService);
  });

  it("lists the last activity of every account in milliseconds", async () => {
    accountService.accountActivity$ = of({
      [userId]: new Date(1_000),
      [otherUserId]: new Date(2_000),
    } as Record<UserId, Date>);

    await expect(sut.list()).resolves.toEqual({ [userId]: 1_000, [otherUserId]: 2_000 });
  });

  it("overwrites a user's last activity", async () => {
    await sut.set(userId, 3_000);

    expect(accountService.setAccountActivity).toHaveBeenCalledWith(userId, new Date(3_000));
  });
});
