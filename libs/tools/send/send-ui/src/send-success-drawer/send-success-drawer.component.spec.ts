import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SelfHostedEnvironment } from "@bitwarden/common/platform/services/default-environment.service";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import {
  DIALOG_DATA,
  I18nMockService,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";

import { SendSuccessDrawerComponent } from "./send-success-drawer.component";

describe("SendSuccessDrawerComponent", () => {
  let fixture: ComponentFixture<SendSuccessDrawerComponent>;
  let component: SendSuccessDrawerComponent;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let toastService: MockProxy<ToastService>;

  const sendView = {
    id: "test-send-id",
    authType: AuthType.None,
    deletionDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    type: SendType.Text,
    accessId: "abc",
    urlB64Key: "123",
  } as SendView;

  beforeEach(async () => {
    platformUtilsService = mock<PlatformUtilsService>();
    toastService = mock<ToastService>();

    const environmentService = mock<EnvironmentService>();
    Object.defineProperty(environmentService, "environment$", {
      configurable: true,
      get: () => of(new SelfHostedEnvironment({ webVault: "https://example.com" })),
    });

    await TestBed.configureTestingModule({
      imports: [TypographyModule],
      providers: [
        { provide: DIALOG_DATA, useValue: { send: sendView } },
        { provide: EnvironmentService, useValue: environmentService },
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              sendCreated: "Send created",
              sendCreatedSuccessfully: "Send has been created successfully",
              sendCreatedDescriptionV2: "Send ready to share with anyone",
              sendLink: "Send link",
              copyLink: "Copy Send Link",
              close: "Close",
              valueCopied: (value) => `${value} copied`,
              oneHour: "1 hour",
              oneDay: "1 day",
              durationTimeHours: (hours) => `${hours} hours`,
              days: (days) => `${days} days`,
            }),
        },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: ToastService, useValue: toastService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SendSuccessDrawerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  it("should render the success content for the created Send", () => {
    expect(fixture.nativeElement.textContent).toContain("Send has been created successfully");
    expect(fixture.nativeElement.textContent).toContain("Send ready to share with anyone");
  });

  it("should copy the Send link when the copy button is clicked", () => {
    const copyButton = fixture.nativeElement.querySelector(
      "bit-dialog button[buttonType='primary']",
    ) as HTMLButtonElement;
    copyButton.click();

    expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(
      "https://example.com/#/send/abc/123",
    );
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success" }),
    );
  });
});
