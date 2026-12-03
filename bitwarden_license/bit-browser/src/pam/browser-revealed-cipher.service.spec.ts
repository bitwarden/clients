import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessageSender } from "@bitwarden/common/platform/messaging";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { BrowserRevealedCipherService } from "./browser-revealed-cipher.service";
import { PAM_REFRESH_LEASES } from "./lease-messages";
import { at, leaseEntry, NOW, seedLeases } from "./leased-cipher.state.spec-util";
import { ONLINE_POLL_MS } from "./online";

describe("BrowserRevealedCipherService", () => {
  const userId = "user-id" as UserId;
  const otherUserId = "other-user-id" as UserId;
  const cipherId = "leased" as CipherId;

  let stateProvider: FakeStateProvider;
  let authStatuses$: BehaviorSubject<Record<UserId, AuthenticationStatus>>;
  let cipherService: MockProxy<CipherService>;
  let messageSender: MockProxy<MessageSender>;
  let service: BrowserRevealedCipherService;
  let onLine: jest.SpyInstance<boolean>;

  const view = (id: string, partial = false) =>
    Object.assign(new CipherView(), { id, partial, name: id });
  const ids = (views: ReadonlyMap<CipherId, CipherView>) => [...views.keys()];
  /** Settles promises and timers due now, under fake timers. */
  const flush = () => jest.advanceTimersByTimeAsync(0);
  const goOnline = (online: boolean) => {
    onLine.mockReturnValue(online);
    globalThis.dispatchEvent(new Event(online ? "online" : "offline"));
  };

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    onLine = jest.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    stateProvider = new FakeStateProvider(mockAccountServiceWith(userId));
    authStatuses$ = new BehaviorSubject<Record<UserId, AuthenticationStatus>>({
      [userId]: AuthenticationStatus.Unlocked,
    });
    const authService = mock<AuthService>();
    authService.authStatuses$ = authStatuses$;
    cipherService = mock<CipherService>();
    cipherService.decrypt.mockImplementation(async (cipher: Cipher) => view(cipher.id));
    messageSender = mock<MessageSender>();

    service = new BrowserRevealedCipherService(
      stateProvider,
      authService,
      cipherService,
      messageSender,
      mock<LogService>(),
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    onLine.mockRestore();
  });

  describe("offline", () => {
    beforeEach(async () => {
      await seedLeases(stateProvider, userId, [leaseEntry("leased", at(60_000))]);
      await flush();
    });

    it("serves no views while offline", async () => {
      goOnline(false);

      expect(ids(await firstValueFrom(service.revealed$(userId)))).toEqual([]);
      expect(service.get(userId, cipherId)).toBeUndefined();
      expect(service.isRevealed(userId, cipherId)).toBe(false);
    });

    it("serves no views when it starts offline", async () => {
      onLine.mockReturnValue(false);
      const authService = mock<AuthService>();
      authService.authStatuses$ = authStatuses$;
      const offlineService = new BrowserRevealedCipherService(
        stateProvider,
        authService,
        cipherService,
        messageSender,
        mock<LogService>(),
      );
      await flush();

      expect(ids(await firstValueFrom(offlineService.revealed$(userId)))).toEqual([]);
      expect(offlineService.isRevealed(userId, cipherId)).toBe(false);
    });

    it("back online, asks for a re-check and serves the copies only once state is refreshed after it", async () => {
      goOnline(false);
      await jest.advanceTimersByTimeAsync(1_000);

      goOnline(true);
      await flush();

      expect(messageSender.send).toHaveBeenCalledWith(PAM_REFRESH_LEASES, { userId });
      expect(ids(await firstValueFrom(service.revealed$(userId)))).toEqual([]);
      expect(service.get(userId, cipherId)).toBeUndefined();

      await seedLeases(stateProvider, userId, [leaseEntry("leased", at(60_000))], Date.now());
      await flush();

      expect(ids(await firstValueFrom(service.revealed$(userId)))).toEqual(["leased"]);
      expect(service.isRevealed(userId, cipherId)).toBe(true);
    });

    it("back online, getOrReveal does not serve a copy from before the reconnect", async () => {
      goOnline(false);
      await jest.advanceTimersByTimeAsync(1_000);
      goOnline(true);
      await flush();

      const revealed = service.getOrReveal(userId, cipherId);
      await jest.advanceTimersByTimeAsync(10_000);

      expect(await revealed).toBeNull();
    });

    describe("without online or offline events, as in a Chromium service worker", () => {
      it("refuses the copies as soon as the browser reports offline", async () => {
        onLine.mockReturnValue(false);

        expect(service.get(userId, cipherId)).toBeUndefined();
        expect(service.isRevealed(userId, cipherId)).toBe(false);
        expect(ids(await firstValueFrom(service.revealed$(userId)))).toEqual([]);
        expect(await service.getOrReveal(userId, cipherId)).toBeNull();
      });

      it("back online, serves nothing until state is refreshed after the reconnect", async () => {
        onLine.mockReturnValue(false);
        await jest.advanceTimersByTimeAsync(ONLINE_POLL_MS);

        onLine.mockReturnValue(true);
        expect(service.get(userId, cipherId)).toBeUndefined();
        await jest.advanceTimersByTimeAsync(ONLINE_POLL_MS);

        expect(messageSender.send).toHaveBeenCalledWith(PAM_REFRESH_LEASES, { userId });
        expect(service.get(userId, cipherId)).toBeUndefined();

        await seedLeases(stateProvider, userId, [leaseEntry("leased", at(60_000))], Date.now());
        await flush();

        expect(service.get(userId, cipherId)?.id).toBe("leased");
      });
    });

    it("serves nothing back online when the background has dropped the copies", async () => {
      goOnline(false);
      await seedLeases(stateProvider, userId, [], NOW);
      await flush();

      goOnline(true);
      await flush();

      expect(ids(await firstValueFrom(service.revealed$(userId)))).toEqual([]);
    });

    it("swaps the stored view back in for a restricted cipher", async () => {
      const stored = view("leased", true);
      const emissions: CipherView[] = [];
      const subscription = service
        .displayView$(userId, stored)
        .subscribe((shown) => emissions.push(shown));

      goOnline(false);
      subscription.unsubscribe();

      expect(emissions.map((shown) => shown.partial)).toEqual([false, true]);
      expect(emissions[1]).toBe(stored);
    });

    it("getOrReveal returns null at once without asking the background", async () => {
      goOnline(false);

      const revealed = service.getOrReveal(userId, cipherId);
      await flush();

      expect(await revealed).toBeNull();
      expect(messageSender.send).not.toHaveBeenCalled();
    });
  });

  describe("revealed$", () => {
    it("emits the decrypted live copies of an unlocked user", async () => {
      await seedLeases(stateProvider, userId, [
        leaseEntry("leased", at(60_000)),
        leaseEntry("lapsed", at(-1)),
      ]);
      await flush();

      const revealed = await firstValueFrom(service.revealed$(userId));

      expect(ids(revealed)).toEqual(["leased"]);
      expect(cipherService.decrypt).toHaveBeenCalledWith(expect.any(Cipher), userId);
    });

    it("emits nothing for a user who is not unlocked", async () => {
      await seedLeases(stateProvider, otherUserId, [leaseEntry("theirs")]);
      await flush();

      expect(ids(await firstValueFrom(service.revealed$(otherUserId)))).toEqual([]);
    });

    it("drops a copy that decrypts to a partial view or another cipher", async () => {
      cipherService.decrypt.mockImplementation(async (cipher: Cipher) =>
        cipher.id === "partial" ? view("partial", true) : view("someone-else"),
      );
      await seedLeases(stateProvider, userId, [leaseEntry("partial"), leaseEntry("mismatch")]);
      await flush();

      expect(ids(await firstValueFrom(service.revealed$(userId)))).toEqual([]);
    });

    it("drops a copy that fails to decrypt", async () => {
      cipherService.decrypt.mockRejectedValue(new Error("boom"));
      await seedLeases(stateProvider, userId, [leaseEntry("leased")]);
      await flush();

      expect(ids(await firstValueFrom(service.revealed$(userId)))).toEqual([]);
    });

    it("clears the user's views in this process when the user locks", async () => {
      await seedLeases(stateProvider, userId, [leaseEntry("leased")]);
      await flush();

      authStatuses$.next({ [userId]: AuthenticationStatus.Locked });
      await flush();

      expect(ids(await firstValueFrom(service.revealed$(userId)))).toEqual([]);
      expect(service.isRevealed(userId, cipherId)).toBe(false);
    });

    it("drops a view once its lease lapses", async () => {
      await seedLeases(stateProvider, userId, [leaseEntry("leased", at(60_000))]);
      await flush();
      expect(service.isRevealed(userId, cipherId)).toBe(true);

      await jest.advanceTimersByTimeAsync(60_000);

      expect(service.isRevealed(userId, cipherId)).toBe(false);
      expect(ids(await firstValueFrom(service.revealed$(userId)))).toEqual([]);
    });
  });

  describe("get", () => {
    it("returns the live view synchronously", async () => {
      await seedLeases(stateProvider, userId, [leaseEntry("leased")]);
      await flush();

      expect(service.get(userId, cipherId)?.id).toBe("leased");
      expect(service.get(otherUserId, cipherId)).toBeUndefined();
    });
  });

  describe("displayView$", () => {
    it("returns a view that is not restricted as it is", async () => {
      const stored = view("leased");

      expect(await firstValueFrom(service.displayView$(userId, stored))).toBe(stored);
      expect(messageSender.send).not.toHaveBeenCalled();
    });

    it("asks the background to re-check the leases once per subscription of a restricted cipher", async () => {
      const display$ = service.displayView$(userId, view("leased", true));
      expect(messageSender.send).not.toHaveBeenCalled();

      const subscription = display$.subscribe();
      await seedLeases(stateProvider, userId, [leaseEntry("leased")]);
      await flush();
      subscription.unsubscribe();

      expect(messageSender.send).toHaveBeenCalledTimes(1);
      expect(messageSender.send).toHaveBeenCalledWith(PAM_REFRESH_LEASES, { userId });
    });

    it("shows the stored view without waiting for the re-check", async () => {
      const stored = view("leased", true);

      expect(await firstValueFrom(service.displayView$(userId, stored))).toBe(stored);
    });

    it("swaps in the revealed view of a restricted cipher, and the stored view without one", async () => {
      const stored = view("leased", true);
      const emissions: CipherView[] = [];
      const subscription = service
        .displayView$(userId, stored)
        .subscribe((shown) => emissions.push(shown));

      await seedLeases(stateProvider, userId, [leaseEntry("leased", at(60_000))]);
      await flush();
      await jest.advanceTimersByTimeAsync(60_000);
      subscription.unsubscribe();

      expect(emissions.map((shown) => shown.partial)).toEqual([true, false, true]);
      expect(emissions[2]).toBe(stored);
    });
  });

  describe("getOrReveal", () => {
    it("returns the live view without asking the background", async () => {
      await seedLeases(stateProvider, userId, [leaseEntry("leased")]);
      await flush();

      const revealed = await service.getOrReveal(userId, cipherId);

      expect(revealed?.id).toBe("leased");
      expect(messageSender.send).not.toHaveBeenCalled();
    });

    it("asks the background for the cipher and returns its copy once written", async () => {
      messageSender.send.mockImplementation(() => {
        void seedLeases(stateProvider, userId, [leaseEntry("leased")], NOW);
      });

      const revealed = await service.getOrReveal(userId, cipherId);

      expect(messageSender.send).toHaveBeenCalledWith(PAM_REFRESH_LEASES, { userId, cipherId });
      expect(revealed?.id).toBe("leased");
    });

    it("returns null when the background writes no copy for the cipher", async () => {
      messageSender.send.mockImplementation(() => {
        void seedLeases(stateProvider, userId, [], NOW);
      });

      expect(await service.getOrReveal(userId, cipherId)).toBeNull();
    });

    it("returns null when the background does not answer in time", async () => {
      const revealed = service.getOrReveal(userId, cipherId);
      await jest.advanceTimersByTimeAsync(10_000);

      expect(await revealed).toBeNull();
    });
  });

  describe("refresh", () => {
    it("asks the background to re-fetch the cipher and waits for the write", async () => {
      let written = false;
      messageSender.send.mockImplementation(() => {
        void seedLeases(stateProvider, userId, [leaseEntry("leased")], NOW).then(
          () => (written = true),
        );
      });

      await service.refresh(userId, cipherId);

      expect(messageSender.send).toHaveBeenCalledWith(PAM_REFRESH_LEASES, { userId, cipherId });
      expect(written).toBe(true);
    });
  });
});
