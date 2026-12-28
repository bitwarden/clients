import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { GlobalStateProvider } from "@bitwarden/common/platform/state";
import { FakeGlobalState, FakeGlobalStateProvider } from "@bitwarden/common/spec";

import {
  QUICK_FILTERS_SETTING_SEEN_KEY,
  SHOW_QUICK_FILTERS_KEY,
  VaultQuickFilterSettingsService,
} from "./vault-quick-filter-settings.service";

describe("VaultQuickFilterSettingsService", () => {
  let service: VaultQuickFilterSettingsService;
  let state: FakeGlobalState<boolean>;
  let seenState: FakeGlobalState<boolean>;
  let flag$: BehaviorSubject<boolean>;
  let getFeatureFlag$: jest.Mock;

  beforeEach(() => {
    const globalStateProvider = new FakeGlobalStateProvider();
    state = globalStateProvider.getFake(SHOW_QUICK_FILTERS_KEY);
    seenState = globalStateProvider.getFake(QUICK_FILTERS_SETTING_SEEN_KEY);

    flag$ = new BehaviorSubject<boolean>(true);
    getFeatureFlag$ = jest.fn().mockReturnValue(flag$);

    TestBed.configureTestingModule({
      providers: [
        { provide: GlobalStateProvider, useValue: globalStateProvider },
        { provide: ConfigService, useValue: { getFeatureFlag$ } },
      ],
    });

    service = TestBed.inject(VaultQuickFilterSettingsService);
  });

  describe("showQuickFilters$", () => {
    it("defaults to false when nothing is stored", async () => {
      state.stateSubject.next(null);

      await expect(firstValueFrom(service.showQuickFilters$)).resolves.toBe(false);
    });

    it("emits the stored value", async () => {
      state.stateSubject.next(true);

      await expect(firstValueFrom(service.showQuickFilters$)).resolves.toBe(true);
    });
  });

  describe("available$", () => {
    it("reads the quick filters feature flag", async () => {
      await expect(firstValueFrom(service.available$)).resolves.toBe(true);

      expect(getFeatureFlag$).toHaveBeenCalledWith(FeatureFlag.PM47721_BrowserQuickFilters);
    });
  });

  describe("enabled$", () => {
    it.each([
      { flag: false, setting: false, expected: false },
      { flag: false, setting: true, expected: false },
      { flag: true, setting: false, expected: false },
      { flag: true, setting: true, expected: true },
    ])("is $expected when the flag is $flag and the setting is $setting", async (c) => {
      flag$.next(c.flag);
      state.stateSubject.next(c.setting);

      await expect(firstValueFrom(service.enabled$)).resolves.toBe(c.expected);
    });

    it("follows the flag live and keeps the stored setting", async () => {
      state.stateSubject.next(true);
      flag$.next(false);
      const emissions: boolean[] = [];
      const sub = service.enabled$.subscribe((v) => emissions.push(v));

      flag$.next(true);
      flag$.next(false);
      sub.unsubscribe();

      expect(emissions).toEqual([false, true, false]);
      await expect(firstValueFrom(service.showQuickFilters$)).resolves.toBe(true);
    });
  });

  describe("showDiscoveryBerry$", () => {
    it.each([
      { flag: false, seen: false, expected: false },
      { flag: true, seen: false, expected: true },
      { flag: true, seen: true, expected: false },
    ])("is $expected when the flag is $flag and seen is $seen", async (c) => {
      flag$.next(c.flag);
      seenState.stateSubject.next(c.seen);

      await expect(firstValueFrom(service.showDiscoveryBerry$)).resolves.toBe(c.expected);
    });

    it("clears once the setting is changed", async () => {
      seenState.stateSubject.next(false);
      await expect(firstValueFrom(service.showDiscoveryBerry$)).resolves.toBe(true);

      await service.setShowQuickFilters(true);

      await expect(firstValueFrom(service.showDiscoveryBerry$)).resolves.toBe(false);
    });
  });

  describe("setShowQuickFilters", () => {
    it.each([true, false])("persists %s", async (value) => {
      await service.setShowQuickFilters(value);

      expect(state.nextMock).toHaveBeenCalledWith(value);
      await expect(firstValueFrom(service.showQuickFilters$)).resolves.toBe(value);
    });
  });
});
