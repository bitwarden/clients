import { mock } from "jest-mock-extended";

import { NodeApiService } from "./node-api.service";

jest.mock("https-proxy-agent", () => ({
  HttpsProxyAgent: class {
    constructor(readonly proxy: string) {}
  },
}));

describe("NodeApiService proxy routing", () => {
  const originalEnv = process.env;

  const proxyFor = async (requestUrl: string, connectionUrl = requestUrl) => {
    const request = new Request(requestUrl);
    jest.spyOn(global, "fetch").mockResolvedValue(undefined);
    await NodeApiService.prototype.nativeFetch.call(mock<NodeApiService>(), request);
    return (request as any).agent(new URL(connectionUrl))?.proxy;
  };

  beforeEach(() => {
    process.env = {};
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("connects directly when no proxy is configured", async () => {
    expect(await proxyFor("https://vault.example")).toBeUndefined();
  });

  it("selects the proxy by URL scheme", async () => {
    process.env.http_proxy = "http://http-proxy.example";
    process.env.https_proxy = "http://https-proxy.example";

    expect(await proxyFor("http://vault.example")).toBe("http://http-proxy.example");
    expect(await proxyFor("https://vault.example")).toBe("http://https-proxy.example");
  });

  it("bypasses the proxy for a host in no_proxy", async () => {
    process.env.https_proxy = "http://proxy.example";
    process.env.no_proxy = "vault.example";

    expect(await proxyFor("https://vault.example")).toBeUndefined();
  });

  it("rechecks exclusions when a redirect changes the destination", async () => {
    process.env.https_proxy = "http://proxy.example";
    process.env.no_proxy = "vault.example";

    expect(await proxyFor("https://vault.example", "https://elsewhere.example")).toBe(
      "http://proxy.example",
    );
  });
});
