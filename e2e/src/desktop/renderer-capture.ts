import type { ConsoleRecord, RequestRecord } from "../failure-artifacts";

export interface RendererCapture {
  console: ConsoleRecord[];
  /** Finished requests, removed from the buffer by the drain. */
  requests: RequestRecord[];
  /** Requests still in flight, which stay buffered. */
  pending: RequestRecord[];
}

const CAPTURE_KEY = "__e2eRendererCapture";

/**
 * The desktop session is classic WebDriver, so the renderer's console and network are read in the
 * Electron main process instead: it attaches the DevTools protocol to every window and buffers
 * what it reports until {@link drainRendererCapture}. Headers and bodies are never kept.
 */
export async function startRendererCapture(driver: WebdriverIO.Browser) {
  await driver.electron.execute((electron, key) => {
    const store = {
      console: [] as any[],
      requests: new Map<string, any>(),
      finished: [] as any[],
    };
    (globalThis as any)[key] = store;

    const argText = (arg: any) =>
      arg.value !== undefined ? String(arg.value) : (arg.description ?? arg.type);

    const logConsole = (level: string, text: string, frame: any = {}) =>
      store.console.push({
        time: Date.now(),
        level,
        text,
        location: [frame.url, frame.lineNumber, frame.columnNumber]
          .filter((part) => part !== undefined && part !== "")
          .join(":"),
      });

    const finish = (id: string, timestamp: number, result: Record<string, unknown>) => {
      const request = store.requests.get(id);
      if (request) {
        Object.assign(request, result, { durationMs: (timestamp - request.startTimestamp) * 1000 });
        store.requests.delete(id);
        store.finished.push(request);
      }
    };

    const onMessage = (method: string, params: any) => {
      switch (method) {
        case "Runtime.consoleAPICalled":
          logConsole(
            params.type,
            params.args.map(argText).join(" "),
            params.stackTrace?.callFrames?.[0],
          );
          break;
        case "Runtime.exceptionThrown": {
          const details = params.exceptionDetails;
          logConsole(
            "error",
            details.exception?.description ?? details.text,
            details.stackTrace?.callFrames?.[0] ?? details,
          );
          break;
        }
        case "Log.entryAdded":
          logConsole(params.entry.level, params.entry.text, params.entry);
          break;
        case "Network.requestWillBeSent":
          if (params.redirectResponse) {
            finish(params.requestId, params.timestamp, { status: params.redirectResponse.status });
          }
          store.requests.set(params.requestId, {
            time: Math.round(params.wallTime * 1000),
            startTimestamp: params.timestamp,
            durationMs: 0,
            method: params.request.method,
            url: params.request.url,
            resourceType: params.type ?? "Other",
          });
          break;
        case "Network.responseReceived": {
          const request = store.requests.get(params.requestId);
          if (request) {
            request.status = params.response.status;
          }
          break;
        }
        case "Network.loadingFinished":
          finish(params.requestId, params.timestamp, {});
          break;
        case "Network.loadingFailed":
          finish(params.requestId, params.timestamp, {
            error: params.canceled ? "canceled" : params.errorText,
          });
          break;
      }
    };

    const attach = (contents: Electron.WebContents) => {
      try {
        contents.debugger.attach("1.3");
      } catch {
        return;
      }
      contents.debugger.on("message", (_event, method, params) => onMessage(method, params));
      contents.debugger.on("detach", () =>
        contents.once("did-start-navigation", () => attach(contents)),
      );
      for (const command of ["Network.enable", "Runtime.enable", "Log.enable"]) {
        contents.debugger.sendCommand(command).catch((): void => undefined);
      }
    };

    // DevTools' own window is left alone: attaching to it would interfere with the inspector.
    const attachUnlessDevTools = (contents: Electron.WebContents) => {
      const current = contents.getURL();
      if (current && !current.startsWith("devtools://")) {
        attach(contents);
        return;
      }
      contents.once("did-start-navigation", (_event, url) => {
        if (!url.startsWith("devtools://")) {
          attach(contents);
        }
      });
    };

    electron.app.on("web-contents-created", (_event, contents) => attachUnlessDevTools(contents));
    electron.webContents.getAllWebContents().forEach(attachUnlessDevTools);
  }, CAPTURE_KEY);
}

export async function drainRendererCapture(driver: WebdriverIO.Browser): Promise<RendererCapture> {
  return driver.electron.execute((_electron, key) => {
    const store = (globalThis as any)[key];
    return {
      console: store.console.splice(0),
      requests: store.finished.splice(0),
      pending: [...store.requests.values()],
    };
  }, CAPTURE_KEY) as Promise<RendererCapture>;
}
