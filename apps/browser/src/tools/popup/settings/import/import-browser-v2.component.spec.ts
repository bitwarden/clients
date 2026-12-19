import { TestBed } from "@angular/core/testing";
import { Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";

import { PremiumTrialTourService } from "../../../../billing/popup/premium-trial/premium-trial-tour.service";

import { ImportBrowserV2Component } from "./import-browser-v2.component";

describe("ImportBrowserV2Component", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;

  let premiumTrialTourService: MockProxy<PremiumTrialTourService>;
  let router: MockProxy<Router>;
  let component: ImportBrowserV2Component;

  beforeEach(() => {
    premiumTrialTourService = mock<PremiumTrialTourService>();
    router = mock<Router>();

    TestBed.configureTestingModule({
      imports: [ImportBrowserV2Component],
      providers: [
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: PremiumTrialTourService, useValue: premiumTrialTourService },
        { provide: Router, useValue: router },
      ],
    }).overrideComponent(ImportBrowserV2Component, {
      set: { template: "", imports: [], providers: [] },
    });
    component = TestBed.createComponent(ImportBrowserV2Component).componentInstance;
  });

  it("starts the reverse Premium trial's tour for the user, then opens vault settings, after a successful import", async () => {
    await component["onSuccessfulImport"]("");

    expect(premiumTrialTourService.start).toHaveBeenCalledWith(userId);
    expect(router.navigate).toHaveBeenCalledWith(["/vault-settings"]);
    expect(premiumTrialTourService.start.mock.invocationCallOrder[0]).toBeLessThan(
      router.navigate.mock.invocationCallOrder[0],
    );
  });
});
