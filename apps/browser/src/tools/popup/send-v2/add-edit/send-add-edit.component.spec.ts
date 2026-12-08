import { Location } from "@angular/common";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute, Params, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { DialogService, ToastService } from "@bitwarden/components";
import {
  SendFormConfig,
  SendFormConfigService,
  SendFormGenerationService,
  SendFormService,
  SendPolicyService,
} from "@bitwarden/send-ui";

import { UpgradeNudgeOnEntryService } from "../../../../billing/popup/services/upgrade-nudge-on-entry.service";

import { SendAddEditComponent } from "./send-add-edit.component";

describe("SendAddEditComponent", () => {
  let fixture: ComponentFixture<SendAddEditComponent>;
  let queryParams: BehaviorSubject<Params>;
  let navigate: jest.Mock;
  let upgradeNudgeOnEntryService: MockProxy<UpgradeNudgeOnEntryService>;
  let sendFormService: MockProxy<SendFormService>;

  const newFileSend: Params = { type: String(SendType.File), isNew: "true" };
  const newTextSend: Params = { type: String(SendType.Text), isNew: "true" };
  const existingFileSend: Params = { type: String(SendType.File), sendId: "send-id" };

  const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

  const open = async (params: Params) => {
    queryParams.next(params);
    fixture = TestBed.createComponent(SendAddEditComponent);
    fixture.detectChanges();
    await settle();
  };

  beforeEach(async () => {
    queryParams = new BehaviorSubject<Params>(newFileSend);
    navigate = jest.fn().mockResolvedValue(true);
    upgradeNudgeOnEntryService = mock<UpgradeNudgeOnEntryService>();
    upgradeNudgeOnEntryService.showUpgradeNudgeOnEntry.mockResolvedValue(undefined);
    sendFormService = mock<SendFormService>();

    const sendFormConfigService = mock<SendFormConfigService>();
    sendFormConfigService.buildConfig.mockImplementation(
      async (mode, _sendId, sendType) =>
        ({ mode, sendType, areSendsAllowed: true }) as SendFormConfig,
    );

    await TestBed.configureTestingModule({
      imports: [SendAddEditComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { queryParams } },
        { provide: Router, useValue: { navigate } },
        { provide: Location, useValue: mock<Location>() },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: SendApiService, useValue: mock<SendApiService>() },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: SendPolicyService, useValue: mock<SendPolicyService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: SendFormService, useValue: sendFormService },
        { provide: UpgradeNudgeOnEntryService, useValue: upgradeNudgeOnEntryService },
      ],
    })
      .overrideComponent(SendAddEditComponent, {
        set: {
          imports: [],
          providers: [
            { provide: SendFormConfigService, useValue: sendFormConfigService },
            {
              provide: SendFormGenerationService,
              useValue: mock<SendFormGenerationService>(),
            },
          ],
        },
      })
      .overrideTemplate(SendAddEditComponent, "")
      .compileComponents();
  });

  describe("File Send upgrade nudge", () => {
    it("shows the upgrade nudge on entry with the File Send options when adding a File Send", async () => {
      await open(newFileSend);

      expect(upgradeNudgeOnEntryService.showUpgradeNudgeOnEntry).toHaveBeenCalledTimes(1);
      const [options] = upgradeNudgeOnEntryService.showUpgradeNudgeOnEntry.mock.calls[0];
      expect(options).toEqual({
        titleKey: "fileSendUpgradeTitle",
        descriptionKey: "fileSendUpgradeDescription",
        checkoutFeatureNameKey: "fileSendFeatureName",
      });
      expect(navigate).not.toHaveBeenCalled();
    });

    it("lets the nudge see when the screen is gone", async () => {
      await open(newFileSend);
      const [, , destroyRef] = upgradeNudgeOnEntryService.showUpgradeNudgeOnEntry.mock.calls[0];

      expect(destroyRef.destroyed).toBe(false);
      fixture.destroy();

      expect(destroyRef.destroyed).toBe(true);
    });

    it("returns to the Send list when the nudge is dismissed", async () => {
      await open(newFileSend);
      const [, onDismissed] = upgradeNudgeOnEntryService.showUpgradeNudgeOnEntry.mock.calls[0];

      await onDismissed();

      expect(sendFormService.abortPendingSubmission).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(["tabs/send"]);
    });

    it("does not show the upgrade nudge when adding a Text Send", async () => {
      await open(newTextSend);

      expect(upgradeNudgeOnEntryService.showUpgradeNudgeOnEntry).toHaveBeenCalledTimes(0);
    });

    it("does not show the upgrade nudge when opening an existing File Send", async () => {
      await open(existingFileSend);

      expect(upgradeNudgeOnEntryService.showUpgradeNudgeOnEntry).toHaveBeenCalledTimes(0);
    });
  });
});
