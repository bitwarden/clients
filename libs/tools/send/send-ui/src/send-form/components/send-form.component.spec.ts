import { Component, input, NgZone, output, provideZoneChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormGroup } from "@angular/forms";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { ToastService } from "@bitwarden/components";
import { ItemDetailsV2Component } from "@bitwarden/vault";

import { SendFormConfig } from "../abstractions/send-form-config.service";
import { SendFormService } from "../abstractions/send-form.service";

// SendFormComponent must load before SendDetailsComponent: send-details imports the package barrel,
// which re-exports SendFormComponent, so loading send-details first leaves its viewChild type undefined.
import { SendFormComponent } from "./send-form.component";
// eslint-disable-next-line import/order
import { SendDetailsComponent } from "./send-details/send-details.component";

// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({ selector: "tools-send-details", template: "" })
class SendDetailsStubComponent {
  readonly editing = input<boolean>();
  readonly openPasswordGenerator = output<void>();
}

describe("SendFormComponent", () => {
  let fixture: ComponentFixture<SendFormComponent>;
  let resolveInitialize: () => void;

  beforeEach(async () => {
    const sendFormService = mock<SendFormService>();
    Object.assign(sendFormService, {
      sendForm: () => new FormGroup({}),
      sendFormConfig: { sendType: SendType.Text },
    });
    sendFormService.initializeSendForm.mockImplementation(
      () => new Promise<void>((resolve) => (resolveInitialize = resolve)),
    );

    await TestBed.configureTestingModule({
      imports: [SendFormComponent],
      providers: [
        provideZoneChangeDetection(),
        { provide: SendFormService, useValue: sendFormService },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: I18nService, useValue: mock<I18nService>({ t: (key: string) => key }) },
        { provide: EnvironmentService, useValue: { environment$: of(undefined) } },
        { provide: AccountService, useValue: { activeAccount$: of(undefined) } },
        { provide: CipherService, useValue: mock<CipherService>() },
      ],
    })
      .overrideComponent(SendFormComponent, {
        remove: { imports: [SendDetailsComponent, ItemDetailsV2Component] },
        add: { imports: [SendDetailsStubComponent] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(SendFormComponent);
    fixture.componentRef.setInput("formId", "send-form");
    fixture.componentRef.setInput("config", { mode: "edit" } as SendFormConfig);
    fixture.componentRef.setInput("editing", true);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  });

  it("shows the Send details once loading finishes outside the Angular zone", async () => {
    const details = () => fixture.nativeElement.querySelector("tools-send-details");
    expect(details()).toBeNull();

    // On desktop the decryption behind initializeSendForm can resolve outside the Angular zone, so
    // init() continues outside it. That previously left the details hidden until a later event
    // (such as hovering the close button) refreshed the view.
    const ngZone = TestBed.inject(NgZone);
    await ngZone.runOutsideAngular(async () => {
      const init = fixture.componentInstance.init();
      resolveInitialize();
      await init;
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(details()).not.toBeNull();
  });
});
