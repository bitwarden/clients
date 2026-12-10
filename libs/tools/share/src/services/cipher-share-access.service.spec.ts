import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { CipherShareAccessService } from "./cipher-share-access.service";
import { ShareItemService } from "./share-item.service";
import { ShareAvailability, ShareLinkService } from "./share-link.service";

describe("CipherShareAccessService", () => {
  let service: CipherShareAccessService;
  let shareLinkService: MockProxy<ShareLinkService>;
  let shareItemService: MockProxy<ShareItemService>;
  let availability: BehaviorSubject<ShareAvailability>;

  const cipher = Object.assign(new CipherView(), { id: "cipher-id", name: "item" });

  /** Lets the deferred tracking microtask run and its answer land. */
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  beforeEach(() => {
    availability = new BehaviorSubject<ShareAvailability>("available");
    shareLinkService = mock<ShareLinkService>();
    shareLinkService.shareAvailability$.mockReturnValue(availability.asObservable());
    shareItemService = mock<ShareItemService>();

    TestBed.configureTestingModule({
      providers: [
        { provide: ShareLinkService, useValue: shareLinkService },
        { provide: ShareItemService, useValue: shareItemService },
      ],
    });
    service = TestBed.inject(CipherShareAccessService);
  });

  describe("canShare", () => {
    it("is false until the share check has resolved", async () => {
      expect(service.canShare(cipher)).toBe(false);

      await settle();

      expect(service.canShare(cipher)).toBe(true);
    });

    it("reflects the latest answer from shareAvailability$", async () => {
      service.canShare(cipher);
      await settle();

      availability.next("unavailable");

      expect(service.canShare(cipher)).toBe(false);
    });

    it("checks each cipher on its own", async () => {
      const other = Object.assign(new CipherView(), { id: "other-id", name: "other" });
      service.canShare(cipher);
      service.canShare(other);
      await settle();

      expect(shareLinkService.shareAvailability$).toHaveBeenCalledTimes(2);
    });

    it("subscribes once per cipher, however often it is read", async () => {
      service.canShare(cipher);
      await settle();
      service.canShare(cipher);
      service.canShare(cipher);
      await settle();

      expect(shareLinkService.shareAvailability$).toHaveBeenCalledTimes(1);
    });

    it("stops watching the least-recently-read cipher once the cap is exceeded", async () => {
      const ciphers = Array.from({ length: 201 }, (_, i) =>
        Object.assign(new CipherView(), { id: `cipher-${i}`, name: `item ${i}` }),
      );
      ciphers.forEach((c) => service.canShare(c));
      await settle();

      // cipher-0 was the least recently read, so it was evicted and its answer dropped.
      service.canShare(ciphers[0]);
      await settle();

      expect(shareLinkService.shareAvailability$).toHaveBeenCalledTimes(202);
    });

    it("keeps a cipher that was read recently when the cap is exceeded", async () => {
      const ciphers = Array.from({ length: 200 }, (_, i) =>
        Object.assign(new CipherView(), { id: `cipher-${i}`, name: `item ${i}` }),
      );
      ciphers.forEach((c) => service.canShare(c));
      await settle();

      // Touch cipher-0 so cipher-1 becomes the least recently read, then overflow by one.
      service.canShare(ciphers[0]);
      await settle();
      service.canShare(Object.assign(new CipherView(), { id: "overflow", name: "overflow" }));
      await settle();

      // Still watched, so reading it again does not subscribe a second time: 200 + overflow = 201.
      service.canShare(ciphers[0]);
      await settle();
      expect(shareLinkService.shareAvailability$).toHaveBeenCalledTimes(201);
    });

    it("is false for a cipher without an id", async () => {
      const unsaved = new CipherView();

      expect(service.canShare(unsaved)).toBe(false);
      await settle();

      expect(shareLinkService.shareAvailability$).not.toHaveBeenCalled();
    });
  });

  describe("requiresUpgrade", () => {
    it("is false until the share check has resolved", async () => {
      availability.next("upgrade");

      expect(service.requiresUpgrade(cipher)).toBe(false);
      await settle();

      expect(service.requiresUpgrade(cipher)).toBe(true);
    });

    it("is true only when the user needs Premium to share", async () => {
      availability.next("upgrade");
      service.requiresUpgrade(cipher);
      await settle();

      expect(service.requiresUpgrade(cipher)).toBe(true);
      expect(service.canShare(cipher)).toBe(false);
    });

    it("is false when the item can be shared", async () => {
      service.requiresUpgrade(cipher);
      await settle();

      expect(service.requiresUpgrade(cipher)).toBe(false);
    });

    it("is false when the item can't be shared at all", async () => {
      availability.next("unavailable");
      service.requiresUpgrade(cipher);
      await settle();

      expect(service.requiresUpgrade(cipher)).toBe(false);
    });
  });

  describe("share", () => {
    it("runs the same share flow as the share link directive", async () => {
      await service.share(cipher);

      expect(shareItemService.share).toHaveBeenCalledWith(cipher);
      expect(shareItemService.showUpgradeNudge).not.toHaveBeenCalled();
    });

    it("opens the upgrade nudge instead of sharing when the user needs Premium", async () => {
      availability.next("upgrade");
      service.requiresUpgrade(cipher);
      await settle();

      await service.share(cipher);

      expect(shareItemService.showUpgradeNudge).toHaveBeenCalled();
      expect(shareItemService.share).not.toHaveBeenCalled();
    });
  });
});
