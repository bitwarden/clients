import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { UserId } from "@bitwarden/common/types/guid";

import { PremiumTrialFirstRunService } from "./premium-trial-first-run.service";
import { PremiumTrialTourService } from "./premium-trial-tour.service";

describe("PremiumTrialFirstRunService", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;

  let premiumTrialTourService: MockProxy<PremiumTrialTourService>;
  let sut: PremiumTrialFirstRunService;

  beforeEach(() => {
    premiumTrialTourService = mock<PremiumTrialTourService>();
    premiumTrialTourService.start.mockResolvedValue();

    TestBed.configureTestingModule({
      providers: [
        PremiumTrialFirstRunService,
        { provide: PremiumTrialTourService, useValue: premiumTrialTourService },
      ],
    });
    sut = TestBed.inject(PremiumTrialFirstRunService);
  });

  it("begins the trial tour on an open that showed the result of an import", async () => {
    await sut.promptsOpened(userId, { showedImportResult: true });

    expect(premiumTrialTourService.start).toHaveBeenCalledTimes(1);
    expect(premiumTrialTourService.start).toHaveBeenCalledWith(userId);
  });

  it("does not begin the trial tour when there was no import result to show", async () => {
    await sut.promptsOpened(userId, { showedImportResult: false });

    expect(premiumTrialTourService.start).not.toHaveBeenCalled();
  });

  it("is not ready until the page's first-run prompts are done", async () => {
    expect(sut.ready()).toBe(false);

    await sut.promptsOpened(userId, { showedImportResult: false });

    expect(sut.ready()).toBe(true);
  });

  it("is not ready while the tour is still being started", async () => {
    let started!: () => void;
    premiumTrialTourService.start.mockReturnValue(
      new Promise<void>((resolve) => (started = resolve)),
    );

    const opened = sut.promptsOpened(userId, { showedImportResult: true });
    expect(sut.ready()).toBe(false);

    started();
    await opened;
    expect(sut.ready()).toBe(true);
  });

  it("becomes ready even when the tour fails to start", async () => {
    premiumTrialTourService.start.mockRejectedValue(new Error("state"));

    await expect(sut.promptsOpened(userId, { showedImportResult: true })).rejects.toThrow();

    expect(sut.ready()).toBe(true);
  });
});
