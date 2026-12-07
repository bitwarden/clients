import { ActivatedRoute, Router } from "@angular/router";
import { mock } from "jest-mock-extended";

import { OrganizationUserApiService } from "@bitwarden/admin-console/common";
import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { EventSystemUser, EventType, EventView } from "@bitwarden/common/dirt/event-logs";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ProviderService } from "@bitwarden/common/provider";
import { DialogService, ToastService } from "@bitwarden/components";

import { EventExportService } from "../../../../tools/event-export";
import { EventItemNameService } from "../../services/event-item-name.service";
import {
  EventService,
  MEMBER_EVENTS_HREF_PREFIX,
  SEND_EVENTS_HREF_PREFIX,
} from "../../services/event.service";

import { EventsComponent } from "./events.component";

describe("EventsComponent Send access linking", () => {
  let component: any;
  let dialogService: ReturnType<typeof mock<DialogService>>;
  let router: ReturnType<typeof mock<Router>>;

  beforeEach(() => {
    const eventService = mock<EventService>();
    eventService.getDefaultDateFilters.mockReturnValue(["", ""]);
    const i18n = mock<I18nService>();
    i18n.t.mockImplementation((id: string) => id);
    dialogService = mock<DialogService>();
    router = mock<Router>();

    component = new EventsComponent(
      mock<ApiService>(),
      mock<ActivatedRoute>(),
      eventService,
      i18n,
      mock<EventExportService>(),
      mock<PlatformUtilsService>(),
      mock<LogService>(),
      mock<UserNamePipe>(),
      mock<OrganizationService>(),
      mock<OrganizationUserApiService>(),
      mock<OrganizationApiServiceAbstraction>(),
      mock<ProviderService>(),
      mock<FileDownloadService>(),
      mock<ToastService>(),
      mock<AccountService>(),
      dialogService,
      mock<ConfigService>(),
      mock<ActivatedRoute>(),
      router,
      mock<EventItemNameService>(),
    );

    component.organizationId = "org-1";
    component.orgUsersUserIdMap = new Map<string, any>([
      [
        "member-user-id",
        { name: "Jack Smith", email: "jack@org.com", organizationUserId: "org-user-1" },
      ],
      [
        "creator-user-id",
        { name: "Pat Owner", email: "pat@org.com", organizationUserId: "org-user-2" },
      ],
    ]);
  });

  const sendAccess = (over: Partial<EventView>): EventView =>
    ({ type: EventType.Send_Accessed_Text, ...over }) as EventView;

  // A click whose target is a <code> inside an <a href="…">, mirroring the interactive-id links in messages.
  const clickOnHref = (href: string) => {
    const anchor = document.createElement("a");
    anchor.setAttribute("href", href);
    const code = document.createElement("code");
    anchor.appendChild(code);
    return { target: code, preventDefault: jest.fn() } as unknown as Event;
  };

  describe("isSendAccessMemberLink", () => {
    it("links when the accessor is a confirmed member", () => {
      const e = sendAccess({ actingUserId: "member-user-id", userId: "member-user-id" });
      expect(component.isSendAccessMemberLink(e)).toBe(true);
    });

    it("does NOT link an external access even when the creator is a member (regression)", () => {
      // External accessor: actingUserId is null; EventView.userId falls back to the creator (a member).
      const e = sendAccess({ actingUserId: null, userId: "creator-user-id" });
      expect(component.isSendAccessMemberLink(e)).toBe(false);
    });

    it("does NOT link non-Send events", () => {
      const e = { type: EventType.Cipher_Created, actingUserId: "member-user-id" } as EventView;
      expect(component.isSendAccessMemberLink(e)).toBe(false);
    });
  });

  describe("linkableMemberIds (gates the Send creator id link)", () => {
    it("returns the ids of confirmed members", () => {
      const ids = component.linkableMemberIds();
      expect(ids.has("member-user-id")).toBe(true);
      expect(ids.has("creator-user-id")).toBe(true);
    });

    it("excludes ids that do not resolve to a confirmed member", () => {
      expect(component.linkableMemberIds().has("unknown-id")).toBe(false);
    });
  });

  describe("getUserName (Send access Member column)", () => {
    it("returns the member for a confirmed-member accessor", () => {
      const user = component.getUserName(
        { type: EventType.Send_Accessed_Text, actingUserId: "member-user-id" },
        "member-user-id",
      );
      expect(user.name).toBe("Jack Smith");
    });

    it("returns the claimed-domain label when not a member but domain is present", () => {
      const user = component.getUserName(
        { type: EventType.Send_Accessed_Text, actingUserId: null, domainName: "acme.com" },
        "creator-user-id",
      );
      expect(user.name).toBe("sendAccessExternalDomain");
    });

    it("returns the generic External label otherwise", () => {
      const user = component.getUserName(
        { type: EventType.Send_Accessed_File, actingUserId: null, domainName: null },
        "creator-user-id",
      );
      expect(user.name).toBe("sendAccessExternal");
    });
  });

  describe("getUserName (PAM Member column)", () => {
    it("names Privileged Controls for an auto-approved request filed under the requester", () => {
      const user = component.getUserName(
        {
          type: EventType.Pam_AccessRequest_Approved,
          actingUserId: null,
          systemUser: EventSystemUser.Pam,
        },
        "member-user-id",
      );
      expect(user.name).toBe("privilegedControls");
    });

    it("names Privileged Controls for the lease-expiry sweep", () => {
      const user = component.getUserName(
        {
          type: EventType.Pam_AccessLease_Expired,
          actingUserId: null,
          systemUser: EventSystemUser.Pam,
        },
        "member-user-id",
      );
      expect(user.name).toBe("privilegedControls");
    });

    it("names the approver when a human decided the request", () => {
      const user = component.getUserName(
        {
          type: EventType.Pam_AccessRequest_Approved,
          actingUserId: "creator-user-id",
          systemUser: null,
        },
        "creator-user-id",
      );
      expect(user.name).toBe("Pat Owner");
    });

    it("still names the member for a non-PAM system user event", () => {
      const user = component.getUserName(
        {
          type: EventType.OrganizationUser_Revoked,
          actingUserId: null,
          systemUser: EventSystemUser.SCIM,
        },
        "member-user-id",
      );
      expect(user.name).toBe("Jack Smith");
    });
  });

  describe("getUserName (invite reminder and resend events)", () => {
    it("names System for a reminder sent by the scheduled job", () => {
      const user = component.getUserName(
        {
          type: EventType.OrganizationUser_InviteReminderSent,
          actingUserId: null,
          userId: null,
          systemUser: EventSystemUser.ScheduledJob,
        },
        null,
      );
      expect(user.name).toBe("system");
    });

    it("names Public API for a resend through the Public API", () => {
      const user = component.getUserName(
        {
          type: EventType.OrganizationUser_Reinvited,
          actingUserId: null,
          userId: null,
          systemUser: EventSystemUser.PublicApi,
        },
        null,
      );
      expect(user.name).toBe("publicApi");
    });

    it("names the admin for a resend by an admin", () => {
      const user = component.getUserName(
        {
          type: EventType.OrganizationUser_Reinvited,
          actingUserId: "creator-user-id",
          systemUser: null,
        },
        "creator-user-id",
      );
      expect(user.name).toBe("Pat Owner");
    });
  });

  describe("interactive id clicks open a dialog in place", () => {
    it("opens a Send-scoped events dialog when a Send id is clicked (and does NOT navigate)", () => {
      component.onEventMessageClick(clickOnHref(SEND_EVENTS_HREF_PREFIX + "send-123"));

      expect(dialogService.open).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          data: expect.objectContaining({ entity: "send", entityId: "send-123" }),
        }),
      );
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("opens the member dialog and navigates to Members when a creator id is clicked", () => {
      component.onEventMessageClick(clickOnHref(MEMBER_EVENTS_HREF_PREFIX + "member-user-id"));

      expect(dialogService.open).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          data: expect.objectContaining({
            entity: "user",
            entityId: "org-user-1",
            showUser: true,
          }),
        }),
      );
      expect(router.navigate).toHaveBeenCalledWith(["/organizations", "org-1", "members"]);
    });

    it("opens the member dialog and navigates to Members when a member name is clicked", () => {
      component.memberNameClicked(
        { preventDefault: jest.fn() } as unknown as Event,
        "member-user-id",
      );

      expect(dialogService.open).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          data: expect.objectContaining({ entity: "user", entityId: "org-user-1" }),
        }),
      );
      expect(router.navigate).toHaveBeenCalledWith(["/organizations", "org-1", "members"]);
    });

    it("does nothing when the clicked user id does not resolve to a member", () => {
      component.memberNameClicked({ preventDefault: jest.fn() } as unknown as Event, "unknown-id");

      expect(dialogService.open).not.toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalled();
    });
  });
});

describe("EventsComponent export", () => {
  it("passes the organization's item names to the export", async () => {
    const eventService = mock<EventService>();
    eventService.getDefaultDateFilters.mockReturnValue(["", ""]);
    eventService.formatDateFilters.mockReturnValue(["start", "end"]);
    const exportService = mock<EventExportService>();
    exportService.getEventExport.mockResolvedValue("csv");
    const eventItemNameService = mock<EventItemNameService>();
    const itemNames = new Map([["cipher-1", "Shared AWS root"]]);
    eventItemNameService.getItemNames.mockResolvedValue(itemNames);

    const component: any = new EventsComponent(
      mock<ApiService>(),
      mock<ActivatedRoute>(),
      eventService,
      mock<I18nService>(),
      exportService,
      mock<PlatformUtilsService>(),
      mock<LogService>(),
      mock<UserNamePipe>(),
      mock<OrganizationService>(),
      mock<OrganizationUserApiService>(),
      mock<OrganizationApiServiceAbstraction>(),
      mock<ProviderService>(),
      mock<FileDownloadService>(),
      mock<ToastService>(),
      mock<AccountService>(),
      mock<DialogService>(),
      mock<ConfigService>(),
      mock<ActivatedRoute>(),
      mock<Router>(),
      eventItemNameService,
    );
    const organization = { id: "org-1" };
    const events = [{ cipherId: "cipher-1" } as EventView];
    component.organization = organization;
    component.events.set(events);
    component.continuationToken = null;
    component.dirtyDates = false;

    await component.exportEvents();

    expect(eventItemNameService.getItemNames).toHaveBeenCalledWith(organization, events);
    expect(exportService.getEventExport).toHaveBeenCalledWith(events, itemNames);
  });
});
