import { Location } from "@angular/common";
import { Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Router, UrlSerializer, UrlTree } from "@angular/router";
import { RouterTestingModule } from "@angular/router/testing";
import { mock } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { GlobalStateProvider } from "@bitwarden/common/platform/state";
import {
  FakeGlobalStateProvider,
  FakeStateProvider,
  mockAccountServiceWith,
} from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";

import BrowserPopupUtils from "../../browser/browser-popup-utils";
import { POPUP_ROUTE_HISTORY_KEY } from "../../services/popup-view-cache-background.service";

import {
  PopupRouterCacheService,
  popupRouterCacheGuard,
  resetPopupRouteHistory,
} from "./popup-router-cache.service";

const flushPromises = async () => await new Promise(process.nextTick);

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  template: "",
  standalone: false,
})
export class EmptyComponent {}

describe("Popup router cache guard", () => {
  const configServiceMock = mock<ConfigService>();
  const fakeGlobalStateProvider = new FakeGlobalStateProvider();

  let testBed: TestBed;
  let serializer: UrlSerializer;
  let router: Router;

  let service: PopupRouterCacheService;

  beforeEach(async () => {
    jest.spyOn(configServiceMock, "getFeatureFlag$").mockReturnValue(of(true));

    testBed = TestBed.configureTestingModule({
      imports: [
        RouterTestingModule.withRoutes([
          { path: "a", component: EmptyComponent },
          { path: "b", component: EmptyComponent },
          {
            path: "c",
            component: EmptyComponent,
            data: { doNotSaveUrl: true },
          },
        ]),
      ],
      providers: [
        { provide: ConfigService, useValue: configServiceMock },
        { provide: GlobalStateProvider, useValue: fakeGlobalStateProvider },
      ],
    });

    await testBed.compileComponents();

    router = testBed.inject(Router);
    serializer = testBed.inject(UrlSerializer);

    service = testBed.inject(PopupRouterCacheService);

    await service.setHistory([]);
  });

  it("returns true if the history stack is empty", async () => {
    const response = await firstValueFrom(
      testBed.runInInjectionContext(() => popupRouterCacheGuard()),
    );

    expect(response).toBe(true);
  });

  it("returns true if the history stack is null", async () => {
    await service.setHistory(null);

    const response = await firstValueFrom(
      testBed.runInInjectionContext(() => popupRouterCacheGuard()),
    );

    expect(response).toBe(true);
  });

  it("redirects to the latest stored route", async () => {
    await router.navigate(["a"]);
    await router.navigate(["b"]);

    const response = (await firstValueFrom(
      testBed.runInInjectionContext(() => popupRouterCacheGuard()),
    )) as UrlTree;

    expect(serializer.serialize(response)).toBe("/b");
  });

  it("back method redirects to the previous route", async () => {
    await router.navigate(["a"]);
    await router.navigate(["b"]);

    // wait for router events subscription
    await flushPromises();

    expect(await firstValueFrom(service.history$())).toEqual([
      {
        options: {
          resetRouterCacheOnTabChange: false,
        },
        url: "/a",
      },
      {
        options: {
          resetRouterCacheOnTabChange: false,
        },
        url: "/b",
      },
    ]);

    await service.back();

    expect(await firstValueFrom(service.history$())).toEqual([
      {
        options: {
          resetRouterCacheOnTabChange: false,
        },
        url: "/a",
      },
    ]);
  });

  it("does not save ignored routes", async () => {
    await router.navigate(["a"]);
    await router.navigate(["b"]);
    await router.navigate(["c"]);

    const response = (await firstValueFrom(
      testBed.runInInjectionContext(() => popupRouterCacheGuard()),
    )) as UrlTree;

    expect(serializer.serialize(response)).toBe("/b");
  });

  it("does not save duplicate routes", async () => {
    await router.navigate(["a"]);
    await router.navigate(["a"]);

    await flushPromises();

    expect(await firstValueFrom(service.history$())).toEqual([
      {
        options: {
          resetRouterCacheOnTabChange: false,
        },
        url: "/a",
      },
    ]);
  });

  describe("keepHistoryOnTabChange", () => {
    const keptOnTabChange = { url: "/a", options: { resetRouterCacheOnTabChange: false } };
    const resetOnTabChange = { url: "/b", options: { resetRouterCacheOnTabChange: true } };

    it("stops the last route from resetting the history and returns the history it replaced", async () => {
      const history = [keptOnTabChange, resetOnTabChange];
      await service.setHistory(history);

      await expect(service.keepHistoryOnTabChange()).resolves.toEqual(history);

      expect(await firstValueFrom(service.history$())).toEqual([
        keptOnTabChange,
        { url: "/b", options: { resetRouterCacheOnTabChange: false } },
      ]);
    });

    it.each([
      ["is empty", []],
      ["is null", null],
      ["ends on a route that does not reset", [resetOnTabChange, keptOnTabChange]],
      ["ends on a route with no options", [resetOnTabChange, { url: "/a" }]],
    ])("returns null and leaves the history alone when it %s", async (_, history) => {
      await service.setHistory(history);

      await expect(service.keepHistoryOnTabChange()).resolves.toBeNull();

      expect(await firstValueFrom(service.history$())).toEqual(history);
    });
  });
});

describe("resetPopupRouteHistory", () => {
  it("empties the history the popup would restore, as the popup does itself", async () => {
    const stateProvider = new FakeStateProvider(mockAccountServiceWith("user-1" as UserId));
    const history = stateProvider.getGlobal(POPUP_ROUTE_HISTORY_KEY);
    await history.update(() => [{ url: "/vault-settings" }]);

    await resetPopupRouteHistory(stateProvider);

    expect(await firstValueFrom(history.state$)).toEqual([]);
  });
});

describe("Popup router cache history replay", () => {
  const history = [{ url: "/add-cipher?type=5", options: { resetRouterCacheOnTabChange: false } }];

  const createService = (inPopout: boolean, openedWith = "") => {
    jest.spyOn(BrowserPopupUtils, "inPopout").mockReturnValue(inPopout);
    const fakeGlobalStateProvider = new FakeGlobalStateProvider();
    fakeGlobalStateProvider.getFake(POPUP_ROUTE_HISTORY_KEY).stateSubject.next(history);

    TestBed.configureTestingModule({
      imports: [RouterTestingModule.withRoutes([])],
      providers: [
        { provide: GlobalStateProvider, useValue: fakeGlobalStateProvider },
        { provide: ConfigService, useValue: mock<ConfigService>() },
      ],
    });
    const location = TestBed.inject(Location);
    jest.spyOn(location, "path").mockReturnValue(openedWith);
    const go = jest.spyOn(location, "go").mockImplementation();
    TestBed.inject(PopupRouterCacheService);
    return go;
  };

  afterEach(() => jest.restoreAllMocks());

  it("replays the stored history into the location in the popup", () => {
    const go = createService(false, "/add-cipher?type=5&sshKeyMode=import");

    expect(go.mock.calls).toEqual([["/add-cipher?type=5"]]);
  });

  it("replays the stored history in a generic popout so back() has an entry to return to", () => {
    const go = createService(true, "/add-cipher?type=5");

    expect(go.mock.calls).toEqual([["/add-cipher?type=5"]]);
  });

  it("replays the history and then restores the URL of the import popout", () => {
    const openedWith = "/add-cipher?type=5&sshKeyMode=import";
    const go = createService(true, openedWith);

    expect(go.mock.calls).toEqual([["/add-cipher?type=5"], [openedWith]]);
  });

  it("back() in a generic popout navigates back through the replayed history", async () => {
    createService(true, "/add-cipher?type=5");
    jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(false);
    const location = TestBed.inject(Location);
    const back = jest.spyOn(location, "back").mockImplementation();

    await TestBed.inject(PopupRouterCacheService).back();

    expect(back).toHaveBeenCalled();
  });
});
