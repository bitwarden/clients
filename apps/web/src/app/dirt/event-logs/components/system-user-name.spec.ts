import { mock } from "jest-mock-extended";

import { EventSystemUser } from "@bitwarden/common/dirt/event-logs";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { getSystemUserName } from "./system-user-name";

describe("getSystemUserName", () => {
  const i18n = mock<I18nService>();
  i18n.t.mockImplementation((id: string) => `t(${id})`);

  it.each([
    [EventSystemUser.DomainVerification, "t(domainVerification)"],
    [EventSystemUser.PublicApi, "t(publicApi)"],
    [EventSystemUser.BitwardenPortal, "t(system)"],
    [EventSystemUser.ScheduledJob, "t(system)"],
    [EventSystemUser.Pam, "t(privilegedControls)"],
    [EventSystemUser.Billing, "t(billing)"],
  ])("translates system user %s", (systemUser, expected) => {
    expect(getSystemUserName(systemUser, i18n)).toEqual({ name: expected });
  });

  it("shows SCIM untranslated", () => {
    expect(getSystemUserName(EventSystemUser.SCIM, i18n)).toEqual({ name: "SCIM" });
  });
});
