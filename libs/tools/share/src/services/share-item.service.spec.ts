import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { SHARE_NUDGE_OPTIONS } from "../share-upgrade-nudge-options";
import { SHARE_ITEM_PRESENTER, ShareItemPresenter } from "../tokens/share-item-presenter.token";
import {
  SHARE_PASSWORD_REPROMPT,
  SharePasswordReprompt,
} from "../tokens/share-password-reprompt.token";

import { ShareItemService } from "./share-item.service";

describe("ShareItemService", () => {
  let service: ShareItemService;
  let presenter: MockProxy<ShareItemPresenter>;
  let passwordReprompt: MockProxy<SharePasswordReprompt>;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;

  const cipher = Object.assign(new CipherView(), { id: "cipher-id", name: "item" });

  beforeEach(() => {
    presenter = mock<ShareItemPresenter>();
    passwordReprompt = mock<SharePasswordReprompt>();
    passwordReprompt.passwordRepromptCheck.mockResolvedValue(true);
    premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();

    TestBed.configureTestingModule({
      providers: [
        ShareItemService,
        { provide: SHARE_ITEM_PRESENTER, useValue: presenter },
        { provide: SHARE_PASSWORD_REPROMPT, useValue: passwordReprompt },
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
      ],
    });

    service = TestBed.inject(ShareItemService);
  });

  it("presents the item once re-prompt passes", async () => {
    await service.share(cipher);

    expect(passwordReprompt.passwordRepromptCheck).toHaveBeenCalledWith(cipher);
    expect(presenter.present).toHaveBeenCalledWith(cipher);
  });

  it("does not present when re-prompt fails", async () => {
    passwordReprompt.passwordRepromptCheck.mockResolvedValue(false);

    await service.share(cipher);

    expect(presenter.present).not.toHaveBeenCalled();
  });

  it("skips re-prompt when the caller has already verified", async () => {
    await service.share(cipher, { alreadyVerified: true });

    expect(passwordReprompt.passwordRepromptCheck).not.toHaveBeenCalled();
    expect(presenter.present).toHaveBeenCalledWith(cipher);
  });

  it("hands the item to the presenter untouched, so a surface that needs only the id pays for no lookup", async () => {
    const listViewRow = { id: "cipher-id", name: "item" } as never;

    await service.share(listViewRow);

    expect(presenter.present).toHaveBeenCalledWith(listViewRow);
  });

  it("fails rather than sharing when the client provided no re-prompt", async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [ShareItemService, { provide: SHARE_ITEM_PRESENTER, useValue: presenter }],
    });

    await expect(TestBed.inject(ShareItemService).share(cipher)).rejects.toThrow();
    expect(presenter.present).not.toHaveBeenCalled();
  });

  describe("showUpgradeNudge", () => {
    it("shows the Share upgrade nudge without starting the share flow", async () => {
      await service.showUpgradeNudge();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
        SHARE_NUDGE_OPTIONS,
      );
      expect(passwordReprompt.passwordRepromptCheck).not.toHaveBeenCalled();
      expect(presenter.present).not.toHaveBeenCalled();
    });
  });
});
