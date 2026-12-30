import { Jsonify } from "type-fest";

import { AllowedFeatureFlagTypes } from "../../../enums/feature-flag.enum";
import { PushTechnology } from "../../../enums/push-technology.enum";
import {
  ServerConfigData,
  ThirdPartyServerConfigData,
  EnvironmentServerConfigData,
} from "../../models/data/server-config.data";
import { ServerSettings } from "../../models/domain/server-settings";

type PushConfig =
  | { pushTechnology: PushTechnology.SignalR }
  | { pushTechnology: PushTechnology.WebPush; vapidPublicKey: string }
  | undefined;

const dayInMilliseconds = 24 * 3600 * 1000;

export class ServerConfig {
  version?: string;
  gitHash?: string;
  server?: ThirdPartyServerConfigData;
  environment?: EnvironmentServerConfigData;
  utcDate: Date;
  featureStates: { [key: string]: AllowedFeatureFlagTypes } = {};
  push: PushConfig;
  settings: ServerSettings;

  constructor(serverConfigData: ServerConfigData) {
    this.version = serverConfigData.version;
    this.gitHash = serverConfigData.gitHash;
    this.server = serverConfigData.server;
    this.utcDate = new Date(serverConfigData.utcDate);
    this.environment = serverConfigData.environment;
    this.featureStates = serverConfigData.featureStates;
    const push = serverConfigData.push;
    if (push?.pushTechnology === PushTechnology.WebPush && push.vapidPublicKey != null) {
      this.push = {
        pushTechnology: PushTechnology.WebPush,
        vapidPublicKey: push.vapidPublicKey,
      };
    } else {
      this.push = {
        pushTechnology: PushTechnology.SignalR,
      };
    }
    this.settings = serverConfigData.settings;

    if (this.server?.name == null && this.server?.url == null) {
      this.server = undefined;
    }
  }

  private getAgeInMilliseconds(): number {
    return new Date().getTime() - this.utcDate?.getTime();
  }

  isValid(): boolean {
    return this.getAgeInMilliseconds() <= dayInMilliseconds;
  }

  static fromJSON(obj: Jsonify<ServerConfig>): ServerConfig | null {
    if (obj == null) {
      return null;
    }

    return new ServerConfig(obj);
  }
}
