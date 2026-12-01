import { mock } from "jest-mock-extended";

import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { WebEnvironmentSelectorComponentService } from "./web-environment-selector-component.service";

describe("WebEnvironmentSelectorComponentService", () => {
  function createService(isSelfHost: boolean) {
    const platformUtilsService = mock<PlatformUtilsService>();
    platformUtilsService.isSelfHost.mockReturnValue(isSelfHost);
    return new WebEnvironmentSelectorComponentService(platformUtilsService);
  }

  it("never offers the self-hosted option", () => {
    expect(createService(false).showSelfHostedOption).toBe(false);
    expect(createService(true).showSelfHostedOption).toBe(false);
  });

  it("allows changing the environment on a cloud web vault", () => {
    expect(createService(false).canChangeEnvironment).toBe(true);
  });

  it("does not allow changing the environment on a self-hosted web vault", () => {
    expect(createService(true).canChangeEnvironment).toBe(false);
  });
});
