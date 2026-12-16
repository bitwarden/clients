import { ActivatedRoute, Router } from "@angular/router";
import { mock } from "jest-mock-extended";

import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { EventResponse, EventSystemUser, EventType } from "@bitwarden/common/dirt/event-logs";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ProviderApiServiceAbstraction, ProviderService } from "@bitwarden/common/provider";
import { ToastService } from "@bitwarden/components";
import { EventService } from "@bitwarden/web-vault/app/dirt/event-logs";
import { EventExportService } from "@bitwarden/web-vault/app/tools/event-export";

import { EventsComponent } from "./events.component";

describe("EventsComponent (provider)", () => {
  let component: any;

  beforeEach(() => {
    const eventService = mock<EventService>();
    eventService.getDefaultDateFilters.mockReturnValue(["", ""]);
    const i18n = mock<I18nService>();
    i18n.t.mockImplementation((id: string) => id);

    component = new EventsComponent(
      mock<ApiService>(),
      mock<ActivatedRoute>(),
      eventService,
      i18n,
      mock<ProviderService>(),
      mock<ProviderApiServiceAbstraction>(),
      mock<EventExportService>(),
      mock<PlatformUtilsService>(),
      mock<Router>(),
      mock<LogService>(),
      mock<UserNamePipe>(),
      mock<FileDownloadService>(),
      mock<ToastService>(),
      mock<AccountService>(),
      mock<OrganizationService>(),
    );

    component.providerUsersUserIdMap = new Map<string, any>([
      ["member-user-id", { name: "Jack Smith", email: "jack@provider.com" }],
    ]);
    component.providerOrganizationNameMap = new Map<string, string>([["po-1", "Acme Inc"]]);
  });

  const event = (over: Partial<EventResponse>): EventResponse =>
    ({ type: EventType.ProviderUser_Updated, ...over }) as EventResponse;

  describe("getUserName (Member column)", () => {
    it("names the provider member for a known user id", () => {
      const user = component.getUserName(
        event({ actingUserId: "member-user-id" }),
        "member-user-id",
      );

      expect(user).toEqual({ name: "Jack Smith", email: "jack@provider.com" });
    });

    it("returns a name object for an installation row, so the column is not blank", () => {
      const user = component.getUserName(event({ installationId: "inst-1" }), null);

      expect(user).toEqual({ name: "Installation: inst-1" });
    });

    it("names System for a row written by the Bitwarden portal", () => {
      const user = component.getUserName(
        event({ systemUser: EventSystemUser.BitwardenPortal }),
        null,
      );

      expect(user).toEqual({ name: "system" });
    });

    it("names System for a row written by the scheduled job", () => {
      const user = component.getUserName(event({ systemUser: EventSystemUser.ScheduledJob }), null);

      expect(user).toEqual({ name: "system" });
    });

    it("still names the member when a system user event carries a known user id", () => {
      const user = component.getUserName(
        event({ actingUserId: "member-user-id", systemUser: EventSystemUser.SCIM }),
        "member-user-id",
      );

      expect(user).toEqual({ name: "Jack Smith", email: "jack@provider.com" });
    });

    it("shows SCIM for a row written by SCIM", () => {
      const user = component.getUserName(event({ systemUser: EventSystemUser.SCIM }), null);

      expect(user).toEqual({ name: "SCIM" });
    });

    it("returns null for an unknown user so the base renders Unknown", () => {
      const user = component.getUserName(event({ actingUserId: "someone-else" }), "someone-else");

      expect(user).toBeNull();
    });
  });

  describe("getOrganizationName", () => {
    it("resolves the client organization name from the provider organization id", () => {
      expect(component.getOrganizationName(event({ providerOrganizationId: "po-1" }))).toBe(
        "Acme Inc",
      );
    });

    it("is undefined when the row has no provider organization id", () => {
      expect(component.getOrganizationName(event({}))).toBeUndefined();
    });
  });
});
