import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute, convertToParamMap } from "@angular/router";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { EnvironmentSelectorComponentService } from "@bitwarden/angular/auth/environment-selector/environment-selector-component.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvailableRegionsService } from "@bitwarden/common/platform/abstractions/available-regions.service";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService, ToastService } from "@bitwarden/components";
import { MessageSender } from "@bitwarden/messaging";

import { BrowserApi } from "../../../platform/browser/browser-api";
import {
  PHISHING_DETECTION_CANCEL_COMMAND,
  PHISHING_DETECTION_CONTINUE_COMMAND,
} from "../services/phishing-detection.service";

import { PhishingWarningComponent } from "./phishing-warning.component";

describe("PhishingWarningComponent", () => {
  const mockUserId = "test-user-id" as UserId;
  const mockPhishingUrl = "https://phishing.example.com";

  let fixture: ComponentFixture<PhishingWarningComponent>;
  let component: PhishingWarningComponent;
  let accountService: FakeAccountService;
  let messageSender: ReturnType<typeof mock<MessageSender>>;

  beforeEach(async () => {
    accountService = mockAccountServiceWith(mockUserId);
    messageSender = mock<MessageSender>();

    const environmentService = mock<EnvironmentService>();
    environmentService.environment$ = of(mock<Environment>());
    environmentService.availableRegions.mockReturnValue([]);
    const availableRegionsService = mock<AvailableRegionsService>();
    availableRegionsService.availableRegions$ = of([]);

    jest.spyOn(BrowserApi, "getCurrentTab").mockResolvedValue({ id: 42 } as chrome.tabs.Tab);

    await TestBed.configureTestingModule({
      imports: [PhishingWarningComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({ phishingUrl: mockPhishingUrl })),
          },
        },
        { provide: MessageSender, useValue: messageSender },
        { provide: AccountService, useValue: accountService },
        { provide: I18nService, useValue: { t: jest.fn((key: string) => key) } },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: EnvironmentService, useValue: environmentService },
        { provide: AvailableRegionsService, useValue: availableRegionsService },
        {
          provide: EnvironmentSelectorComponentService,
          useValue: mock<EnvironmentSelectorComponentService>(),
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PhishingWarningComponent);
    component = fixture.componentInstance;
  });

  describe("closeTab", () => {
    it("sends phishing detection cancel command", async () => {
      await component.closeTab();

      expect(messageSender.send).toHaveBeenCalledWith(PHISHING_DETECTION_CANCEL_COMMAND, {
        tabId: 42,
      });
    });
  });

  describe("continueAnyway", () => {
    it("sends phishing detection continue command with url", async () => {
      await component.continueAnyway();

      expect(messageSender.send).toHaveBeenCalledWith(PHISHING_DETECTION_CONTINUE_COMMAND, {
        tabId: 42,
        url: mockPhishingUrl,
      });
    });
  });
});
