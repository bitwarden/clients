import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { GlobalStateProvider } from "@bitwarden/state";
import { FakeGlobalStateProvider } from "@bitwarden/state-test-utils";

import { BrowserApi } from "../../browser/browser-api";
import BrowserPopupUtils, { PopupWidthOptions } from "../../browser/browser-popup-utils";

import { PopupSizeService } from "./popup-size.service";

describe("PopupSizeService", () => {
  let service: PopupSizeService;
  let updateWindowProperties: jest.SpyInstance;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: GlobalStateProvider, useValue: new FakeGlobalStateProvider() }],
    });
    service = TestBed.inject(PopupSizeService);

    jest.spyOn(BrowserPopupUtils, "isInTab").mockResolvedValue(false);
    jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(false);
    jest.spyOn(BrowserPopupUtils, "inPopout").mockReturnValue(true);
    jest
      .spyOn(BrowserApi, "getCurrentWindow")
      .mockResolvedValue(mock<chrome.windows.Window>({ id: 7 }));
    updateWindowProperties = jest.spyOn(BrowserApi, "updateWindowProperties").mockResolvedValue();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    document.body.style.width = "";
    document.documentElement.className = "";
  });

  it("resizes the window of a popout", async () => {
    jest.spyOn(BrowserPopupUtils, "inToolbarPopup").mockReturnValue(false);

    await service.init();
    await service.setHeight();
    await new Promise(process.nextTick);

    expect(updateWindowProperties).toHaveBeenCalledWith(7, { width: PopupWidthOptions.default });
    expect(document.documentElement.classList).toContain("body-full");
  });

  it("sizes the page, not the browser window, when a popout page is in the toolbar popup", async () => {
    jest.spyOn(BrowserPopupUtils, "inToolbarPopup").mockReturnValue(true);

    await service.init();
    await service.setHeight();
    await new Promise(process.nextTick);

    expect(updateWindowProperties).not.toHaveBeenCalled();
    expect(document.body.style.width).toBe(`${PopupWidthOptions.default}px`);
    expect(document.documentElement.classList).not.toContain("body-full");
  });
});
