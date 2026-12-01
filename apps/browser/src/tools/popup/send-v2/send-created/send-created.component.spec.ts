import { CommonModule, Location } from "@angular/common";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { RouterTestingModule } from "@angular/router/testing";
import { MockProxy, mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SelfHostedEnvironment } from "@bitwarden/common/platform/services/default-environment.service";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { ButtonModule, I18nMockService, SvgModule, ToastService } from "@bitwarden/components";

import BrowserPopupUtils from "../../../../platform/browser/browser-popup-utils";
import { PopOutComponent } from "../../../../platform/popup/components/pop-out.component";
import { PopupFooterComponent } from "../../../../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../platform/popup/layout/popup-page.component";
import { PopupRouterCacheService } from "../../../../platform/popup/view-cache/popup-router-cache.service";
import { SendPopoutType } from "../../utils/send-popout-window";

import { SendCreatedComponent } from "./send-created.component";

describe("SendCreatedComponent", () => {
  let component: SendCreatedComponent;
  let fixture: ComponentFixture<SendCreatedComponent>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let sendService: MockProxy<SendService>;
  let toastService: MockProxy<ToastService>;
  let location: MockProxy<Location>;
  let activatedRoute: MockProxy<ActivatedRoute>;
  let environmentService: MockProxy<EnvironmentService>;
  let router: MockProxy<Router>;

  const sendId = "test-send-id";
  let sendView: SendView;
  let sendViewsSubject: BehaviorSubject<SendView[]>;

  beforeEach(async () => {
    platformUtilsService = mock<PlatformUtilsService>();
    sendService = mock<SendService>();
    toastService = mock<ToastService>();
    location = mock<Location>();
    activatedRoute = mock<ActivatedRoute>();
    environmentService = mock<EnvironmentService>();
    router = mock<Router>();

    sendView = {
      id: sendId,
      authType: AuthType.None,
      deletionDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      type: SendType.Text,
      accessId: "abc",
      urlB64Key: "123",
    } as SendView;

    sendViewsSubject = new BehaviorSubject<SendView[]>([sendView]);
    sendService.sendViews$ = sendViewsSubject.asObservable();

    Object.defineProperty(environmentService, "environment$", {
      configurable: true,
      get: () =>
        of(
          new SelfHostedEnvironment({
            webVault: "https://example.com",
            base: "https://example.com",
          }),
        ),
    });

    activatedRoute.snapshot = {
      queryParamMap: {
        get: jest.fn().mockReturnValue(sendId),
      },
    } as any;

    await TestBed.configureTestingModule({
      imports: [
        CommonModule,
        RouterTestingModule,
        JslibModule,
        ButtonModule,
        SvgModule,
        PopOutComponent,
        PopupHeaderComponent,
        PopupPageComponent,
        RouterLink,
        PopupFooterComponent,
        SendCreatedComponent,
      ],
      providers: [
        {
          provide: I18nService,
          useFactory: () => {
            return new I18nMockService({
              back: "back",
              loading: "loading",
              copyLink: "copyLink",
              close: "close",
              createdSend: "createdSend",
              createdSendSuccessfully: "createdSendSuccessfully",
              popOutNewWindow: "popOutNewWindow",
              appLogoLabel: "appLogoLabel",
              sendExpiresInHours: (hours) => `sendExpiresInHours ${hours}`,
              sendExpiresInHoursSingle: "sendExpiresInHoursSingle",
              sendExpiresInDays: (days) => `sendExpiresInDays ${days}`,
              sendExpiresInDaysSingle: "sendExpiresInDaysSingle",
              sendLinkCopied: "sendLinkCopied",
              oneHour: "one hour",
              durationTimeHours: (hours) => `${hours} hours`,
              oneDay: "one day",
              days: (days) => `${days} days`,
              sendCreatedDescriptionV2: (time) => `Send ready for ${time}`,
              sendCreatedDescriptionPassword: (time) => `Password-protected Send ready for ${time}`,
              sendCreatedDescriptionEmail: (time) => `Email-verified Send ready for ${time}`,
            });
          },
        },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: SendService, useValue: sendService },
        { provide: ToastService, useValue: toastService },
        { provide: Location, useValue: location },
        { provide: ActivatedRoute, useValue: activatedRoute },
        { provide: ConfigService, useValue: mock<ConfigService>() },
        { provide: EnvironmentService, useValue: environmentService },
        { provide: PopupRouterCacheService, useValue: mock<PopupRouterCacheService>() },
        { provide: Router, useValue: router },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SendCreatedComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  it("should initialize send, daysAvailable, and hoursAvailable", () => {
    expect(component["send"]).toBe(sendView);
    expect(component["daysAvailable"]).toBe(7);
    expect(component["hoursAvailable"]).toBe(168);
  });

  describe("getHoursAvailable", () => {
    it("returns the correct number of hours", () => {
      sendViewsSubject.next([sendView]);
      fixture.detectChanges();

      expect(component.getHoursAvailable(sendView)).toBeCloseTo(168, 0);
    });
  });

  describe("formattedExpirationTime", () => {
    it("returns formatted time for hours plural", () => {
      sendView.deletionDate = new Date(Date.now() + 5 * 60 * 60 * 1000);
      sendViewsSubject.next([sendView]);
      fixture.detectChanges();

      expect(component.formattedExpirationTime).toBe("5 hours");
    });

    it("returns formatted time for hours singular", () => {
      sendView.deletionDate = new Date(Date.now() + 1 * 60 * 60 * 1000);
      sendViewsSubject.next([sendView]);
      fixture.detectChanges();

      expect(component.formattedExpirationTime).toBe("one hour");
    });

    it("returns formatted time for days plural", () => {
      sendView.deletionDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      sendViewsSubject.next([sendView]);
      fixture.detectChanges();

      expect(component.formattedExpirationTime).toBe("7 days");
    });

    it("returns formatted time for days singular", () => {
      sendView.deletionDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
      sendViewsSubject.next([sendView]);
      fixture.detectChanges();

      expect(component.formattedExpirationTime).toBe("one day");
    });
  });

  describe("auth type specific messages", () => {
    it("should show the correct message for Sends with no authentication", () => {
      sendView.authType = AuthType.None;
      sendViewsSubject.next([sendView]);
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain("createdSendSuccessfully");
      expect(fixture.nativeElement.textContent).toContain("Send ready for");
    });

    it("should show the correct message for Sends with password authentication", () => {
      sendView.authType = AuthType.Password;
      sendViewsSubject.next([sendView]);
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain("createdSendSuccessfully");
      expect(fixture.nativeElement.textContent).toContain("Password-protected Send ready for");
    });

    it("should show the correct message for Sends with email authentication", () => {
      sendView.authType = AuthType.Email;
      sendViewsSubject.next([sendView]);
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain("createdSendSuccessfully");
      expect(fixture.nativeElement.textContent).toContain("Email-verified Send ready for");
    });
  });

  describe("close", () => {
    let inSingleActionPopoutSpy: jest.SpyInstance;
    let closeSingleActionPopoutSpy: jest.SpyInstance;

    beforeEach(() => {
      inSingleActionPopoutSpy = jest.spyOn(BrowserPopupUtils, "inSingleActionPopout");
      closeSingleActionPopoutSpy = jest
        .spyOn(BrowserPopupUtils, "closeSingleActionPopout")
        .mockResolvedValue(undefined);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("closes the popout the extension opened for the file Send flow", async () => {
      inSingleActionPopoutSpy.mockReturnValue(true);

      await component.close();

      expect(inSingleActionPopoutSpy).toHaveBeenCalledWith(window, SendPopoutType.addFileSend);
      expect(closeSingleActionPopoutSpy).toHaveBeenCalledWith(SendPopoutType.addFileSend);
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("navigates back instead of closing a popout the user opened themselves", async () => {
      inSingleActionPopoutSpy.mockReturnValue(false);

      await component.close();

      expect(closeSingleActionPopoutSpy).not.toHaveBeenCalled();
      expect(router.navigate).toHaveBeenCalledWith(["/tabs/send"]);
    });
  });

  describe("copyLink", () => {
    it("should copy link and show toast", async () => {
      const link = "https://example.com/#/send/abc/123";

      await component.copyLink();

      expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(link);
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        title: null,
        message: "sendLinkCopied",
      });
    });
  });
});
