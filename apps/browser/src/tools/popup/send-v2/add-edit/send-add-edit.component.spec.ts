import { Location } from "@angular/common";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute, Params, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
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

import { SendAddEditComponent } from "./send-add-edit.component";

describe("SendAddEditComponent", () => {
  let fixture: ComponentFixture<SendAddEditComponent>;
  let queryParams: BehaviorSubject<Params>;
  let navigate: jest.Mock;
  let configService: MockProxy<ConfigService>;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;
  let sendFormService: MockProxy<SendFormService>;
  let logService: MockProxy<LogService>;
  let toastService: MockProxy<ToastService>;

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

  const onDismissed = (): (() => void) => {
    const [, callback] = premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mock.calls[0];
    if (callback == null) {
      throw new Error("The nudge was opened without an onDismissed callback");
    }
    return callback;
  };

  beforeEach(async () => {
    queryParams = new BehaviorSubject<Params>(newFileSend);
    navigate = jest.fn().mockResolvedValue(true);
    configService = mock<ConfigService>();
    configService.getFeatureFlag.mockResolvedValue(false);
    premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);
    sendFormService = mock<SendFormService>();
    logService = mock<LogService>();
    toastService = mock<ToastService>();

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
        { provide: ToastService, useValue: toastService },
        { provide: SendFormService, useValue: sendFormService },
        { provide: ConfigService, useValue: configService },
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
        { provide: LogService, useValue: logService },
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
    describe("with the upgrade paths flag off", () => {
      it("does not ask the nudge service when adding a File Send", async () => {
        await open(newFileSend);

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
      });
    });

    describe("with the upgrade paths flag on", () => {
      beforeEach(() => {
        configService.getFeatureFlag.mockResolvedValue(true);
      });

      it("reads the feature-based upgrade paths flag", async () => {
        await open(newFileSend);

        expect(configService.getFeatureFlag).toHaveBeenCalledWith(
          FeatureFlag.PM42214_FeatureBasedUpgradePaths,
        );
      });

      it("asks the nudge service once with the File Send options when adding a File Send", async () => {
        await open(newFileSend);

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(1);
        const [options] = premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mock.calls[0];
        expect(options).toEqual({
          titleKey: "fileSendUpgradeTitle",
          descriptionKey: "fileSendUpgradeDescription",
          checkoutFeatureNameKey: "fileSendFeatureName",
        });
        expect(options.unlockedFeatureKeys).toBeUndefined();
      });

      it("stays on the form for a Premium user", async () => {
        premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(true);

        await open(newFileSend);

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalled();
      });

      it("stays on the form while the nudge is open", async () => {
        await open(newFileSend);

        expect(navigate).not.toHaveBeenCalled();
      });

      it("returns to the Send list when the nudge is dismissed", async () => {
        await open(newFileSend);

        onDismissed()();
        await settle();

        expect(sendFormService.abortPendingSubmission).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith(["tabs/send"]);
      });

      it("does not navigate when the nudge is dismissed after the screen is gone", async () => {
        await open(newFileSend);
        fixture.destroy();

        onDismissed()();
        await settle();

        expect(navigate).not.toHaveBeenCalled();
      });

      it("logs when returning to the Send list fails", async () => {
        const error = new Error("navigation failed");
        navigate.mockRejectedValue(error);
        await open(newFileSend);

        onDismissed()();
        await settle();

        expect(logService.error).toHaveBeenCalledWith(
          "Failed to return to the Send list from the File Send upgrade nudge",
          error,
        );
      });

      it("does not ask the nudge service when adding a Text Send", async () => {
        await open(newTextSend);

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      });

      it("does not ask the nudge service when opening an existing File Send", async () => {
        await open(existingFileSend);

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      });

      it("logs and shows an error toast when the nudge check fails", async () => {
        const error = new Error("premium read failed");
        premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockRejectedValue(error);

        await open(newFileSend);

        expect(logService.error).toHaveBeenCalledWith(
          "Failed to show the File Send upgrade nudge",
          error,
        );
        expect(toastService.showToast).toHaveBeenCalledWith({
          variant: "error",
          title: null,
          message: "unexpectedError",
        });
        expect(navigate).not.toHaveBeenCalled();
      });
    });
  });
});
