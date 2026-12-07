import { PushTechnology } from "../../../enums/push-technology.enum";
import { ServerConfigData } from "../../models/data/server-config.data";
import { ServerConfigResponse } from "../../models/response/server-config.response";

import { ServerConfig } from "./server-config";

describe("ServerConfig", () => {
  describe("push", () => {
    it("uses WebPush when the server provides WebPush with a vapid public key", () => {
      const data = new ServerConfigData({});
      data.push = { pushTechnology: PushTechnology.WebPush, vapidPublicKey: "key" };

      const config = new ServerConfig(data);

      expect(config.push).toEqual({
        pushTechnology: PushTechnology.WebPush,
        vapidPublicKey: "key",
      });
    });

    it("falls back to SignalR when the server provides WebPush without a vapid public key", () => {
      const data = new ServerConfigData({});
      data.push = { pushTechnology: PushTechnology.WebPush };

      const config = new ServerConfig(data);

      expect(config.push).toEqual({ pushTechnology: PushTechnology.SignalR });
    });

    it("uses SignalR when the server provides SignalR", () => {
      const data = new ServerConfigData({});
      data.push = { pushTechnology: PushTechnology.SignalR };

      const config = new ServerConfig(data);

      expect(config.push).toEqual({ pushTechnology: PushTechnology.SignalR });
    });

    it("uses SignalR when the server provides no push settings", () => {
      const config = new ServerConfig(new ServerConfigData({}));

      expect(config.push).toEqual({ pushTechnology: PushTechnology.SignalR });
    });

    it("uses SignalR when the response builds an empty push object", () => {
      const config = new ServerConfig(new ServerConfigData(new ServerConfigResponse({})));

      expect(config.push).toEqual({ pushTechnology: PushTechnology.SignalR });
    });

    it("keeps WebPush and its key when a stored config is rehydrated", () => {
      const data = new ServerConfigData({});
      data.push = { pushTechnology: PushTechnology.WebPush, vapidPublicKey: "key" };
      const original = new ServerConfig(data);

      const restored = ServerConfig.fromJSON(JSON.parse(JSON.stringify(original)));

      expect(restored?.push).toEqual(original.push);
    });
  });

  describe("server", () => {
    it("is undefined when the server has neither a name nor a url", () => {
      const data = new ServerConfigData({});
      data.server = {};

      const config = new ServerConfig(data);

      expect(config.server).toBeUndefined();
    });
  });

  describe("fromJSON", () => {
    it("returns null for a null object", () => {
      expect(ServerConfig.fromJSON(null as any)).toBeNull();
    });
  });
});
