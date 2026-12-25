import {
  PERMISSIONS_POLICY_REPORT_COMMAND,
  reportIframeAttributesWhenReady,
} from "./iframe-allow-reporter";

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

describe("reportIframeAttributesWhenReady", () => {
  it("does not call send when the document has no iframes", () => {
    const doc = makeDoc("<html><body><div></div></body></html>");
    const send = jest.fn();

    reportIframeAttributesWhenReady(doc, send);

    expect(send).not.toHaveBeenCalled();
  });

  it("posts the scraped iframes under the expected command when iframes are present", () => {
    const doc = makeDoc(`
      <html><body>
        <iframe src="https://child.example/" allow="publickey-credentials-get"></iframe>
      </body></html>
    `);
    const send = jest.fn();

    reportIframeAttributesWhenReady(doc, send);

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(PERMISSIONS_POLICY_REPORT_COMMAND, {
      iframes: [
        {
          src: "https://child.example/",
          allow: "publickey-credentials-get",
          srcdoc: false,
        },
      ],
    });
  });

  it("reports immediately when readyState is already past 'loading'", () => {
    const doc = makeDoc(`
      <html><body>
        <iframe src="https://a.example/" allow="x"></iframe>
      </body></html>
    `);
    // jsdom's DOMParser yields a Document that's already 'complete', so the
    // synchronous path is what runs here.
    const send = jest.fn();

    reportIframeAttributesWhenReady(doc, send);

    expect(send).toHaveBeenCalledTimes(1);
  });

  it("defers until DOMContentLoaded when the document is still loading", () => {
    const doc = makeDoc(`
      <html><body>
        <iframe src="https://a.example/" allow="x"></iframe>
      </body></html>
    `);
    Object.defineProperty(doc, "readyState", { configurable: true, value: "loading" });
    const send = jest.fn();

    reportIframeAttributesWhenReady(doc, send);

    expect(send).not.toHaveBeenCalled();

    doc.dispatchEvent(new Event("DOMContentLoaded"));

    expect(send).toHaveBeenCalledTimes(1);
  });

  it("only fires once even if DOMContentLoaded somehow re-fires", () => {
    const doc = makeDoc(`
      <html><body>
        <iframe src="https://a.example/" allow="x"></iframe>
      </body></html>
    `);
    Object.defineProperty(doc, "readyState", { configurable: true, value: "loading" });
    const send = jest.fn();

    reportIframeAttributesWhenReady(doc, send);
    doc.dispatchEvent(new Event("DOMContentLoaded"));
    doc.dispatchEvent(new Event("DOMContentLoaded"));

    expect(send).toHaveBeenCalledTimes(1);
  });

  it("exports the canonical command string for cross-context reuse", () => {
    expect(PERMISSIONS_POLICY_REPORT_COMMAND).toBe("permissionsPolicyReportFrameAttributes");
  });

  describe("iframes that change after the first report", () => {
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

    function appendIframe(doc: Document, src: string, allow?: string): HTMLIFrameElement {
      const iframe = doc.createElement("iframe");
      iframe.setAttribute("src", src);
      if (allow !== undefined) {
        iframe.setAttribute("allow", allow);
      }
      doc.body.appendChild(iframe);
      return iframe;
    }

    it("reports an iframe inserted after load into a page that had none", async () => {
      const doc = makeDoc("<html><body><div></div></body></html>");
      const send = jest.fn();

      reportIframeAttributesWhenReady(doc, send);
      appendIframe(doc, "https://child.example/passkey", "publickey-credentials-get");
      await flush();

      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(PERMISSIONS_POLICY_REPORT_COMMAND, {
        iframes: [
          {
            src: "https://child.example/passkey",
            allow: "publickey-credentials-get",
            srcdoc: false,
          },
        ],
      });
    });

    it("reports an iframe nested inside an inserted subtree", async () => {
      const doc = makeDoc("<html><body></body></html>");
      const send = jest.fn();

      reportIframeAttributesWhenReady(doc, send);
      const dialog = doc.createElement("div");
      dialog.innerHTML = `<section><iframe src="https://child.example/" allow="publickey-credentials-get"></iframe></section>`;
      doc.body.appendChild(dialog);
      await flush();

      expect(send).toHaveBeenCalledTimes(1);
    });

    it("re-reports when an iframe's allow attribute changes", async () => {
      const doc = makeDoc(
        `<html><body><iframe src="https://child.example/"></iframe></body></html>`,
      );
      const send = jest.fn();

      reportIframeAttributesWhenReady(doc, send);
      expect(send).toHaveBeenCalledTimes(1);

      doc.querySelector("iframe")!.setAttribute("allow", "publickey-credentials-get");
      await flush();

      expect(send).toHaveBeenCalledTimes(2);
      expect(send).toHaveBeenLastCalledWith(PERMISSIONS_POLICY_REPORT_COMMAND, {
        iframes: [
          { src: "https://child.example/", allow: "publickey-credentials-get", srcdoc: false },
        ],
      });
    });

    it("re-reports when an iframe gains a srcdoc attribute", async () => {
      const doc = makeDoc(
        `<html><body><iframe src="https://child.example/" allow="x"></iframe></body></html>`,
      );
      const send = jest.fn();

      reportIframeAttributesWhenReady(doc, send);
      doc.querySelector("iframe")!.setAttribute("srcdoc", "<p>hi</p>");
      await flush();

      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1][1].iframes[0].srcdoc).toBe(true);
    });

    it("re-reports when an iframe is removed", async () => {
      const doc = makeDoc(
        `<html><body><iframe src="https://child.example/" allow="x"></iframe></body></html>`,
      );
      const send = jest.fn();

      reportIframeAttributesWhenReady(doc, send);
      doc.querySelector("iframe")!.remove();
      await flush();

      expect(send).toHaveBeenCalledTimes(2);
      expect(send).toHaveBeenLastCalledWith(PERMISSIONS_POLICY_REPORT_COMMAND, { iframes: [] });
    });

    it("coalesces several insertions in one task into a single report", async () => {
      const doc = makeDoc("<html><body></body></html>");
      const send = jest.fn();

      reportIframeAttributesWhenReady(doc, send);
      appendIframe(doc, "https://a.example/", "x");
      appendIframe(doc, "https://b.example/", "y");
      await flush();

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][1].iframes).toHaveLength(2);
    });

    it("ignores DOM changes that don't involve iframes", async () => {
      const doc = makeDoc(
        `<html><body><iframe src="https://child.example/" allow="x"></iframe></body></html>`,
      );
      const send = jest.fn();

      reportIframeAttributesWhenReady(doc, send);
      const img = doc.createElement("img");
      doc.body.appendChild(img);
      img.setAttribute("src", "https://cdn.example/a.png");
      await flush();

      expect(send).toHaveBeenCalledTimes(1);
    });

    it("doesn't resend when the iframes are re-rendered unchanged", async () => {
      const doc = makeDoc(
        `<html><body><iframe src="https://child.example/" allow="x"></iframe></body></html>`,
      );
      const send = jest.fn();

      reportIframeAttributesWhenReady(doc, send);
      const iframe = doc.querySelector("iframe")!;
      iframe.remove();
      doc.body.appendChild(iframe);
      await flush();

      expect(send).toHaveBeenCalledTimes(1);
    });

    it("waits for DOMContentLoaded before observing a loading document", async () => {
      const doc = makeDoc("<html><body></body></html>");
      Object.defineProperty(doc, "readyState", { configurable: true, value: "loading" });
      const send = jest.fn();

      reportIframeAttributesWhenReady(doc, send);
      appendIframe(doc, "https://child.example/", "x");
      await flush();
      expect(send).not.toHaveBeenCalled();

      doc.dispatchEvent(new Event("DOMContentLoaded"));
      appendIframe(doc, "https://other.example/", "y");
      await flush();

      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1][1].iframes).toHaveLength(2);
    });

    it("stops reporting after the returned stop function is called", async () => {
      const doc = makeDoc("<html><body></body></html>");
      const send = jest.fn();

      const stop = reportIframeAttributesWhenReady(doc, send);
      stop();
      appendIframe(doc, "https://child.example/", "x");
      await flush();

      expect(send).not.toHaveBeenCalled();
    });

    it("never starts when stopped before DOMContentLoaded", async () => {
      const doc = makeDoc(
        `<html><body><iframe src="https://child.example/" allow="x"></iframe></body></html>`,
      );
      Object.defineProperty(doc, "readyState", { configurable: true, value: "loading" });
      const send = jest.fn();

      const stop = reportIframeAttributesWhenReady(doc, send);
      stop();
      doc.dispatchEvent(new Event("DOMContentLoaded"));
      await flush();

      expect(send).not.toHaveBeenCalled();
    });
  });
});
