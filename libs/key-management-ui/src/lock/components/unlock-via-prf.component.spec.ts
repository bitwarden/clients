import { Location } from "@angular/common";
import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import {
  BaseRouteReuseStrategy,
  RouteReuseStrategy,
  provideRouter,
  withHashLocation,
} from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { DialogService } from "@bitwarden/components";

import { LockComponentService, UnlockOptions } from "../services/lock-component.service";
import { WebAuthnPrfUnlockService } from "../services/webauthn-prf-unlock.service";

import { UnlockViaPrfComponent } from "./unlock-via-prf.component";

describe("UnlockViaPrfComponent", () => {
  const userId = "user-id" as UserId;
  const userKey = {} as UserKey;

  let fixture: ComponentFixture<UnlockViaPrfComponent>;
  let component: UnlockViaPrfComponent;
  let webAuthnPrfUnlockService: MockProxy<WebAuthnPrfUnlockService>;
  let lockComponentService: MockProxy<LockComponentService>;
  let dialogService: MockProxy<DialogService>;
  let location: MockProxy<Location>;

  const prfOptions = (popoutOnClick?: boolean): UnlockOptions["prf"] => ({
    enabled: true,
    popoutOnClick,
  });

  const setPrfOptions = async (options: UnlockOptions["prf"]) => {
    fixture.componentRef.setInput("prfOptions", options);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    webAuthnPrfUnlockService = mock<WebAuthnPrfUnlockService>();
    lockComponentService = mock<LockComponentService>();
    dialogService = mock<DialogService>();
    location = mock<Location>();
    location.path.mockReturnValue("/lock");
    webAuthnPrfUnlockService.isPrfUnlockAvailable.mockResolvedValue(true);
    webAuthnPrfUnlockService.unlockVaultWithPrf.mockResolvedValue(userKey);
    lockComponentService.popOutBrowserExtension.mockResolvedValue();

    await TestBed.configureTestingModule({
      imports: [UnlockViaPrfComponent],
      providers: [
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: WebAuthnPrfUnlockService, useValue: webAuthnPrfUnlockService },
        { provide: LockComponentService, useValue: lockComponentService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: mock<I18nService>({ t: (key: string) => key }) },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: Location, useValue: location },
      ],
    })
      .overrideProvider(DialogService, { useValue: dialogService })
      .compileComponents();

    fixture = TestBed.createComponent(UnlockViaPrfComponent);
    component = fixture.componentInstance;
  });

  describe.each([
    ["false", false],
    ["absent", undefined],
  ])("popoutOnClick %s", (_, popoutOnClick) => {
    it("unlocks in this window and opens no popout", async () => {
      await setPrfOptions(prfOptions(popoutOnClick));
      const emitted = jest.fn();
      component.unlockSuccess.subscribe(emitted);

      await component.unlockViaPrf();

      expect(webAuthnPrfUnlockService.unlockVaultWithPrf).toHaveBeenCalledWith(userId);
      expect(lockComponentService.popOutBrowserExtension).not.toHaveBeenCalled();
      expect(emitted).toHaveBeenCalledWith(userKey);
    });
  });

  describe("autoStartPrf query param", () => {
    // Mimics the browser: replacing the url changes what path() returns next.
    const withPath = (path: string) => {
      location.path.mockReturnValue(path);
      location.replaceState.mockImplementation((next) => location.path.mockReturnValue(next));
    };

    it("starts the passkey on init and removes the param", async () => {
      withPath("/lock?autoStartPrf=true");
      await setPrfOptions(prfOptions(false)); // the first change detection runs ngOnInit

      expect(webAuthnPrfUnlockService.unlockVaultWithPrf).toHaveBeenCalledTimes(1);
      expect(webAuthnPrfUnlockService.unlockVaultWithPrf).toHaveBeenCalledWith(userId);
      expect(location.replaceState).toHaveBeenCalledWith("/lock");
    });

    it("does not start the passkey again when the button is re-created", async () => {
      withPath("/lock?autoStartPrf=true");
      await setPrfOptions(prfOptions(false));

      fixture.destroy();
      fixture = TestBed.createComponent(UnlockViaPrfComponent);
      await setPrfOptions(prfOptions(false));

      expect(webAuthnPrfUnlockService.unlockVaultWithPrf).toHaveBeenCalledTimes(1);
    });

    it("does not start the passkey on init without the param", async () => {
      await setPrfOptions(prfOptions(false));

      expect(webAuthnPrfUnlockService.unlockVaultWithPrf).not.toHaveBeenCalled();
    });
  });

  describe("popoutOnClick true", () => {
    beforeEach(async () => {
      await setPrfOptions(prfOptions(true));
    });

    it("opens a popout and does not start the passkey in this window", async () => {
      await component.unlockViaPrf();

      expect(lockComponentService.popOutBrowserExtension).toHaveBeenCalledTimes(1);
      expect(webAuthnPrfUnlockService.unlockVaultWithPrf).not.toHaveBeenCalled();
    });

    it("shows an error and does not start the passkey when the popout fails to open", async () => {
      lockComponentService.popOutBrowserExtension.mockRejectedValue(new Error("no window"));

      await component.unlockViaPrf();

      expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(1);
      expect(webAuthnPrfUnlockService.unlockVaultWithPrf).not.toHaveBeenCalled();
      expect(component.unlocking).toBe(false);
    });
  });
});

// The extension popup rebuilds a route's components on every navigation, including to the same page
// (NoRouteReuseStrategy). A real router is needed to see what that does to a running unlock.
describe("UnlockViaPrfComponent in a router that never reuses routes", () => {
  const userKey = {} as UserKey;
  const emitted = jest.fn();

  @Component({
    imports: [UnlockViaPrfComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<bit-unlock-via-prf
      [prfOptions]="{ enabled: true }"
      (unlockSuccess)="emitted($event)"
    />`,
  })
  class HostComponent {
    readonly emitted = emitted;
  }

  class NeverReuse extends BaseRouteReuseStrategy {
    override shouldReuseRoute() {
      return false;
    }
  }

  it("starts once and delivers the user key when opened with autoStartPrf", async () => {
    const webAuthnPrfUnlockService = mock<WebAuthnPrfUnlockService>();
    webAuthnPrfUnlockService.isPrfUnlockAvailable.mockResolvedValue(true);
    webAuthnPrfUnlockService.unlockVaultWithPrf.mockResolvedValue(userKey);
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideRouter([{ path: "lock", component: HostComponent }], withHashLocation()),
        { provide: RouteReuseStrategy, useClass: NeverReuse },
        { provide: AccountService, useValue: mockAccountServiceWith("user-id" as UserId) },
        { provide: WebAuthnPrfUnlockService, useValue: webAuthnPrfUnlockService },
        { provide: LockComponentService, useValue: mock<LockComponentService>() },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: I18nService, useValue: mock<I18nService>({ t: (key: string) => key }) },
        { provide: LogService, useValue: mock<LogService>() },
      ],
    }).compileComponents();

    const harness = await RouterTestingHarness.create("/lock?autoStartPrf=true");
    for (let i = 0; i < 5; i++) {
      harness.detectChanges();
      await harness.fixture.whenStable();
    }

    expect(webAuthnPrfUnlockService.unlockVaultWithPrf).toHaveBeenCalledTimes(1);
    expect(emitted).toHaveBeenCalledWith(userKey);
  });
});
