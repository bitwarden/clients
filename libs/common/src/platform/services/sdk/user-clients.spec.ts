import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, Subject } from "rxjs";

import { ObservableTracker, mockAccountInfoWith } from "../../../../spec";
import { AccountInfo, AccountService } from "../../../auth/abstractions/account.service";
import { TokenService } from "../../../auth/abstractions/token.service";
import { UserId } from "../../../types/guid";
import { LogService } from "../../abstractions/log.service";
import { UserNotLoggedInError } from "../../abstractions/sdk/sdk.service";

import { UserClient } from "./user-client";
import { UserClients } from "./user-clients";

describe("UserClients", () => {
  const userId = "0da62ebd-98bb-4f42-a846-64e8555087d7" as UserId;
  const otherUserId = "5c8e2a1f-3b4d-4e6f-8a9b-0c1d2e3f4a5b" as UserId;

  let accounts$!: BehaviorSubject<Record<UserId, AccountInfo>>;
  let tokens!: Map<UserId, BehaviorSubject<boolean>>;
  let tokenService!: MockProxy<TokenService>;
  let isLongLived!: jest.Mock<Promise<boolean>, [UserId]>;
  let createUserClient!: jest.Mock<UserClient, [UserId]>;
  let logService!: MockProxy<LogService>;
  let userClients!: UserClients;

  beforeEach(() => {
    accounts$ = new BehaviorSubject<Record<UserId, AccountInfo>>({ [userId]: account() });
    tokens = new Map([
      [userId, new BehaviorSubject(true)],
      [otherUserId, new BehaviorSubject(true)],
    ]);
    tokenService = mock<TokenService>();
    tokenService.hasAccessToken$.mockImplementation((id) => tokens.get(id)!);
    isLongLived = jest.fn().mockResolvedValue(true);
    createUserClient = jest.fn().mockImplementation(() => mock<UserClient>());
    logService = mock<LogService>();

    const accountService = mock<AccountService>();
    accountService.accounts$ = accounts$;
    userClients = new UserClients(
      accountService,
      () => tokenService,
      isLongLived,
      createUserClient,
      logService,
    );
  });

  /** Lets the account watch and the flag lookups settle. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  /** The user client objects created so far, in order. */
  const created = () => createUserClient.mock.results.map((result) => result.value as UserClient);

  describe("init", () => {
    it("watches no tokens and creates no objects until it is called", async () => {
      await settle();

      expect(tokenService.hasAccessToken$).not.toHaveBeenCalled();
      expect(createUserClient).not.toHaveBeenCalled();
    });

    it("watches each account once when called twice", async () => {
      userClients.init();
      userClients.init();
      await settle();

      expect(tokenService.hasAccessToken$).toHaveBeenCalledTimes(1);
      expect(createUserClient).toHaveBeenCalledTimes(1);
    });
  });

  describe("the account watch", () => {
    it("creates one object for a logged-in user on the long-lived path", async () => {
      userClients.init();
      await settle();

      expect(createUserClient).toHaveBeenCalledTimes(1);
      expect(createUserClient).toHaveBeenCalledWith(userId);
      expect(userClients.get(userId)).toBe(created()[0]);
    });

    it("creates no object for a user who is not on the long-lived path", async () => {
      isLongLived.mockResolvedValue(false);
      userClients.init();
      await settle();

      expect(createUserClient).not.toHaveBeenCalled();
      expect(userClients.get(userId)).toBeUndefined();
    });

    it("creates no object for an account without an access token", async () => {
      tokens.get(userId)!.next(false);
      userClients.init();
      await settle();

      expect(createUserClient).not.toHaveBeenCalled();
    });

    it("creates an object when the user's access token appears", async () => {
      tokens.get(userId)!.next(false);
      userClients.init();
      await settle();

      tokens.get(userId)!.next(true);
      await settle();

      expect(createUserClient).toHaveBeenCalledTimes(1);
      expect(userClients.get(userId)).toBeDefined();
    });

    it("disposes and removes the object when the access token goes away", async () => {
      userClients.init();
      await settle();
      const [userClient] = created();

      tokens.get(userId)!.next(false);
      await settle();

      expect(userClient.dispose).toHaveBeenCalledTimes(1);
      expect(userClients.get(userId)).toBeUndefined();
    });

    it("creates a fresh object when the user logs in again", async () => {
      userClients.init();
      await settle();
      tokens.get(userId)!.next(false);
      await settle();

      tokens.get(userId)!.next(true);
      await settle();

      const [first, second] = created();
      expect(second).not.toBe(first);
      expect(userClients.get(userId)).toBe(second);
    });

    it("leaves no object when the user logs out while the flag is read", async () => {
      let resolveFlag!: (longLived: boolean) => void;
      isLongLived.mockReturnValue(new Promise((resolve) => (resolveFlag = resolve)));
      userClients.init();
      await settle();

      tokens.get(userId)!.next(false);
      resolveFlag(true);
      await settle();

      expect(userClients.get(userId)).toBeUndefined();
      for (const userClient of created()) {
        expect(userClient.dispose).toHaveBeenCalled();
      }
    });

    it("watches the access token of an account once, however often accounts emit", async () => {
      userClients.init();
      await settle();

      accounts$.next({ ...accounts$.value });
      accounts$.next({ [userId]: account("new-email") });
      await settle();

      expect(tokenService.hasAccessToken$).toHaveBeenCalledTimes(1);
      expect(createUserClient).toHaveBeenCalledTimes(1);
    });

    it("follows an account that is added", async () => {
      userClients.init();
      await settle();

      accounts$.next({ ...accounts$.value, [otherUserId]: account() });
      await settle();

      expect(createUserClient).toHaveBeenCalledWith(otherUserId);
      expect(userClients.get(otherUserId)).toBeDefined();
    });

    it("stops following an account that is removed", async () => {
      accounts$.next({ [userId]: account(), [otherUserId]: account() });
      userClients.init();
      await settle();
      const otherUserClient = userClients.get(otherUserId)!;

      accounts$.next({ [userId]: account() });
      await settle();
      tokens.get(otherUserId)!.next(false);
      tokens.get(otherUserId)!.next(true);
      await settle();

      expect(otherUserClient.dispose).not.toHaveBeenCalled();
      expect(createUserClient).toHaveBeenCalledTimes(2);
    });

    describe("given a failure for one user", () => {
      beforeEach(() => {
        accounts$.next({ [userId]: account(), [otherUserId]: account() });
      });

      it("keeps watching the other users when creating one user's object throws", async () => {
        const error = new Error("create failed");
        createUserClient.mockImplementation((id) => {
          if (id === userId) {
            throw error;
          }
          return mock<UserClient>();
        });
        userClients.init();
        await settle();

        expect(userClients.get(userId)).toBeUndefined();
        expect(userClients.get(otherUserId)).toBeDefined();
        expect(logService.error).toHaveBeenCalledWith(
          `Failed to update the SDK client of user (${userId})`,
          error,
        );

        tokens.get(otherUserId)!.next(false);
        await settle();
        expect(userClients.get(otherUserId)).toBeUndefined();
      });

      it("keeps watching the other users when one user's flag lookup rejects", async () => {
        isLongLived.mockImplementation(async (id) => {
          if (id === userId) {
            throw new Error("lookup failed");
          }
          return true;
        });
        userClients.init();
        await settle();

        expect(userClients.get(userId)).toBeUndefined();
        expect(userClients.get(otherUserId)).toBeDefined();
      });

      it("keeps watching the other users when one user's token stream errors", async () => {
        const failingToken$ = new Subject<boolean>();
        tokenService.hasAccessToken$.mockImplementation((id) =>
          id === userId ? failingToken$ : tokens.get(id)!,
        );
        userClients.init();
        await settle();

        const error = new Error("token failed");
        failingToken$.error(error);
        await settle();

        expect(logService.error).toHaveBeenCalledWith(
          `Failed to watch the access token of user (${userId})`,
          error,
        );
        tokens.get(otherUserId)!.next(false);
        await settle();
        expect(userClients.get(otherUserId)).toBeUndefined();
      });
    });
  });

  describe("remove", () => {
    it("removes the object before disposing it", async () => {
      userClients.init();
      await settle();
      const userClient = userClients.get(userId)!;
      let presentAtDispose: UserClient | undefined;
      jest.mocked(userClient.dispose).mockImplementation(() => {
        presentAtDispose = userClients.get(userId);
      });
      const emissions: (UserClient | undefined)[] = [];
      userClients.get$(userId).subscribe((current) => emissions.push(current));

      userClients.remove(userId);

      expect(presentAtDispose).toBeUndefined();
      expect(emissions).toHaveLength(2);
      expect(emissions[0]).toBe(userClient);
      expect(emissions[1]).toBeUndefined();
      expect(userClient.dispose).toHaveBeenCalledTimes(1);
    });

    it("does nothing for a user without an object", () => {
      expect(() => userClients.remove(userId)).not.toThrow();
    });
  });

  describe("waitForLoggedIn$", () => {
    it("emits the object of a logged-in user and completes", async () => {
      userClients.init();
      await settle();

      await expect(firstValueFrom(userClients.waitForLoggedIn$(userId))).resolves.toBe(
        userClients.get(userId),
      );
    });

    it("waits while the user has a token but no object yet", async () => {
      const tracker = new ObservableTracker(userClients.waitForLoggedIn$(userId), false);
      await settle();
      expect(tracker.emissions).toHaveLength(0);

      userClients.init();

      await tracker.pauseUntilReceived(1);
      expect(tracker.emissions[0]).toBe(userClients.get(userId));
    });

    it("errors with UserNotLoggedInError when the user has no token", async () => {
      tokens.get(userId)!.next(false);

      await expect(firstValueFrom(userClients.waitForLoggedIn$(userId))).rejects.toThrow(
        UserNotLoggedInError,
      );
    });

    it("errors with UserNotLoggedInError when the token goes away before the object exists", async () => {
      const waiting = firstValueFrom(userClients.waitForLoggedIn$(userId));

      tokens.get(userId)!.next(false);

      await expect(waiting).rejects.toThrow(UserNotLoggedInError);
    });
  });
});

function account(email = "email"): AccountInfo {
  return mockAccountInfoWith({ email, name: "name" });
}
