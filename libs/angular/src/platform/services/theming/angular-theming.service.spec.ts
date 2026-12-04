import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom } from "rxjs";

import { ThemeTypes } from "@bitwarden/common/platform/enums";

import { AngularThemingService } from "./angular-theming.service";

class FakeMediaQueryList extends EventTarget {
  constructor(public matches: boolean) {
    super();
  }

  change(matches: boolean) {
    this.matches = matches;
    this.dispatchEvent(Object.assign(new Event("change"), { matches }));
  }
}

describe("AngularThemingService.createSystemThemeFromWindow", () => {
  let mediaQuery: FakeMediaQueryList;
  let fakeWindow: MockProxy<Window>;

  beforeEach(() => {
    mediaQuery = new FakeMediaQueryList(false);
    fakeWindow = mock<Window>();
    fakeWindow.matchMedia.mockReturnValue(mediaQuery as unknown as MediaQueryList);
  });

  it("emits the current system theme on subscribe", async () => {
    const systemTheme$ = AngularThemingService.createSystemThemeFromWindow(fakeWindow);

    expect(await firstValueFrom(systemTheme$)).toBe(ThemeTypes.Light);
  });

  it("emits system theme changes to an existing subscriber", () => {
    const systemTheme$ = AngularThemingService.createSystemThemeFromWindow(fakeWindow);
    const emitted: string[] = [];
    const subscription = systemTheme$.subscribe((theme) => emitted.push(theme));

    mediaQuery.change(true);
    mediaQuery.change(false);
    subscription.unsubscribe();

    expect(emitted).toEqual([ThemeTypes.Light, ThemeTypes.Dark, ThemeTypes.Light]);
  });

  it("gives a subscriber that arrives after a change the theme at the time it subscribes", async () => {
    const systemTheme$ = AngularThemingService.createSystemThemeFromWindow(fakeWindow);

    mediaQuery.change(true);

    expect(await firstValueFrom(systemTheme$)).toBe(ThemeTypes.Dark);
  });
});
