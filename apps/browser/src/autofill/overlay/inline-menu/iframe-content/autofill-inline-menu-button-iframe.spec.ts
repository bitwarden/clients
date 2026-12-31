import { AutofillOverlayPort } from "../../../enums/autofill-overlay.enum";

import { AutofillInlineMenuButtonIframe } from "./autofill-inline-menu-button-iframe";
import { AutofillInlineMenuIframeService } from "./autofill-inline-menu-iframe.service";

jest.mock("./autofill-inline-menu-iframe.service");

describe("AutofillInlineMenuButtonIframe", () => {
  window.customElements.define(
    "autofill-inline-menu-button-iframe",
    class extends HTMLElement {
      constructor() {
        super();
        new AutofillInlineMenuButtonIframe(this);
      }
    },
  );

  afterAll(() => {
    jest.clearAllMocks();
  });

  it("creates a custom element that is an instance of the AutofillIframeElement parent class", () => {
    document.body.innerHTML =
      "<autofill-inline-menu-button-iframe></autofill-inline-menu-button-iframe>";

    const iframe = document.querySelector("autofill-inline-menu-button-iframe");

    expect(iframe).toBeInstanceOf(HTMLElement);
    expect(iframe.shadowRoot).toBeDefined();
  });

  it("uses the light color scheme of the menu pages so that the iframe stays transparent", () => {
    document.body.innerHTML =
      "<autofill-inline-menu-button-iframe></autofill-inline-menu-button-iframe>";

    const [, portName, initStyles] = jest.mocked(AutofillInlineMenuIframeService).mock.lastCall;
    expect(portName).toBe(AutofillOverlayPort.Button);
    expect(initStyles).toMatchObject({ background: "transparent", colorScheme: "light" });
  });
});
