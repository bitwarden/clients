import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { formatTimestamp } from "@bitwarden/bit-pam";
import { DeviceType } from "@bitwarden/common/enums";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import {
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
  I18nMockService,
  ToastService,
} from "@bitwarden/components";

import { AuditRow } from "../access-audit-row";

import { AuditEventDrawerComponent, AuditEventDrawerParams } from "./audit-event-drawer.component";

const ORGANIZATION_ID = "org-1";

const REQUEST_ID = "3a9d5f74-2c18-4c6b-9f0d-71b8e4a2c6d5";
const LEASE_ID = "b27e4c91-5d3a-4f88-a1c6-90e7d5f2b834";

const ADA = { name: "Ada", email: "ada@example.com", organizationUserId: "org-user-1" };
const GRACE = { name: "Grace", email: "grace@example.com", organizationUserId: "org-user-2" };

function row(overrides: Partial<AuditRow> = {}): AuditRow {
  return {
    occurredAt: new Date("2026-08-18T09:00:00.000Z"),
    kindLabelKey: "pamAuditKindAccessActivated",
    actor: "Ada",
    actorId: "user-1",
    actorEmail: "ada@example.com",
    requester: "Grace",
    requesterId: "user-2",
    requesterEmail: "grace@example.com",
    cipherName: "Prod database",
    cipherId: "cipher-1",
    collectionName: "Production",
    collectionId: "collection-1",
    ruleName: "Approval required",
    ruleId: "rule-1",
    targetSystemName: null,
    accessConnectorName: null,
    detail: "Approved for the incident window.",
    ipAddress: "203.0.113.7",
    deviceType: DeviceType.ChromeExtension,
    automated: false,
    inDoubt: false,
    requestId: REQUEST_ID,
    leaseId: LEASE_ID,
    duration: "1 hour",
    exactWindow: "Aug 18, 2026, 9:00 AM – Aug 18, 2026, 10:00 AM",
    extendedUntil: null,
    ...overrides,
  };
}

describe("AuditEventDrawerComponent", () => {
  let fixture: ComponentFixture<AuditEventDrawerComponent>;
  let dialogService: MockProxy<DialogService>;
  let dialogRef: MockProxy<DialogRef>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  const render = async (overrides: Partial<AuditEventDrawerParams> = {}) => {
    const params: AuditEventDrawerParams = {
      row: row(),
      organizationId: ORGANIZATION_ID,
      actor: ADA,
      requester: GRACE,
      canManageAccessRules: true,
      canViewCollections: true,
      ...overrides,
    };

    await TestBed.configureTestingModule({
      imports: [AuditEventDrawerComponent],
      providers: [
        { provide: ConfigService, useValue: { getFeatureFlag$: () => of(false) } },
        provideRouter([]),
        { provide: DIALOG_DATA, useValue: params },
        { provide: DialogService, useValue: dialogService },
        { provide: DialogRef, useValue: dialogRef },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: ToastService, useValue: mock<ToastService>() },
        {
          provide: I18nService,
          // I18nMockService throws on an unknown key, so this is every key the pane can render.
          useValue: new I18nMockService({
            timestamp: "Timestamp",
            sharedFolder: "Shared folder",
            pamAuditColumnActor: "Actor",
            pamAuditColumnRequester: "Requester",
            pamAuditColumnItem: "Item",
            pamAuditColumnDuration: "Duration",
            pamAuditColumnDetail: "Detail",
            device: "Device",
            extension: "Extension",
            ipAddress: "IP Address",
            pamColumnWindow: "Window",
            pamAuditTargetSystem: "Target system",
            pamAuditAccessConnector: "Access connector",
            pamAuditRestricted: "Restricted",
            pamAuditRestrictedItemTooltip: "You don't have access to this item.",
            pamAuditRestrictedSharedFolderTooltip: "You don't have access to this shared folder.",
            pamAccessRequestTitle: "Access request",
            pamAccessRequestLeaseTitle: "Access",
            pamResolverAccessRule: "Access rule",
            pamAuditSystem: "System",
            pamAuditIncomplete: "Incomplete",
            pamAuditOutcomeUnconfirmedTooltip: "Outcome never confirmed.",
            pamAuditDurationExtendedTo: "Extended to __$1__",
            pamAuditKindAccessActivated: "Access activated",
            pamAuditKindAccessExtended: "Access extended",
            pamAuditKindRuleDeleted: "Access rule deleted",
            copyValue: "Copy value",
            copySuccessful: "Copy Successful",
            close: "Close",
          }),
        },
      ],
    })
      // Stubs the dialog shell so tests exercise the pane's own fields, not `bit-dialog`'s chrome.
      .overrideComponent(AuditEventDrawerComponent, {
        remove: { imports: [DialogModule] },
        add: { schemas: [NO_ERRORS_SCHEMA] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(AuditEventDrawerComponent);
    fixture.detectChanges();
  };

  beforeEach(() => {
    dialogService = mock<DialogService>();
    dialogRef = mock<DialogRef>();
    platformUtilsService = mock<PlatformUtilsService>();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  const field = (name: string): HTMLElement =>
    fixture.nativeElement.querySelector(`[data-testid="drawer-${name}"]`);

  const text = (name: string) => field(name).textContent!.trim().replace(/\s+/g, " ");

  const dialogData = () =>
    (dialogService.open.mock.calls[0][1] as { data: Record<string, unknown> }).data;

  describe("title", () => {
    it("titles the pane with the event label", async () => {
      await render();

      expect(fixture.nativeElement.textContent).toContain("Access activated");
    });

    it("carries the in-doubt badge when the outcome never landed", async () => {
      await render({ row: row({ inDoubt: true }) });

      expect(fixture.nativeElement.querySelector("[bitBadge]").textContent!.trim()).toBe(
        "Incomplete",
      );
    });

    it("carries no badge for an event whose outcome landed", async () => {
      await render();

      expect(fixture.nativeElement.querySelector("[bitBadge]")).toBeNull();
    });
  });

  describe("fields", () => {
    it("renders the whole timestamp", async () => {
      await render();

      expect(text("timestamp")).toBe(
        formatTimestamp("en-US", Date.parse("2026-08-18T09:00:00.000Z"), "second"),
      );
    });

    it("renders each populated field", async () => {
      await render();

      expect(text("actor")).toContain("Ada");
      expect(text("requester")).toContain("Grace");
      expect(text("item")).toBe("Prod database");
      expect(text("collection")).toBe("Production");
      expect(text("duration")).toBe("1 hour");
      expect(text("window")).toBe("Aug 18, 2026, 9:00 AM – Aug 18, 2026, 10:00 AM");
      expect(text("detail")).toBe("Approved for the incident window.");
      expect(text("device")).toBe("Extension - Chrome");
      expect(text("ip-address")).toBe("203.0.113.7");
      expect(text("request-id")).toBe("3a9d5f74");
      expect(text("lease-id")).toBe("b27e4c91");
      expect(text("rule")).toBe("Approval required");
    });

    it("puts each identity's email under their name", async () => {
      await render();

      expect(field("actor").querySelector("a")!.textContent!.trim()).toBe("Ada");
      expect(field("actor").querySelector(":scope > div")!.textContent!.trim()).toBe(
        "ada@example.com",
      );
      expect(field("requester").querySelector(":scope > div")!.textContent!.trim()).toBe(
        "grace@example.com",
      );
    });

    it("does not repeat an email that is already the display name", async () => {
      await render({ row: row({ actor: "ada@example.com" }), actor: null });

      expect(text("actor")).toBe("ada@example.com");
    });

    it("falls back to the rule name when the event names no item", async () => {
      await render({
        row: row({ cipherName: null, cipherId: null, ruleName: "Production access" }),
      });

      expect(text("item")).toBe("Production access");
    });

    it("falls back to the access connector when the event names neither an item nor a rule", async () => {
      await render({
        row: row({
          cipherName: null,
          cipherId: null,
          ruleName: null,
          targetSystemName: "prod-postgres-01",
          accessConnectorName: "eu-west-rotator",
        }),
      });

      expect(text("item")).toBe("eu-west-rotator");
      expect(text("target-system")).toBe("prod-postgres-01");
      expect(text("access-connector")).toBe("eu-west-rotator");
    });

    it("falls back to the target system when the event names no access connector either", async () => {
      await render({
        row: row({
          cipherName: null,
          cipherId: null,
          ruleName: null,
          targetSystemName: "prod-postgres-01",
        }),
      });

      expect(text("item")).toBe("prod-postgres-01");
      expect(text("access-connector")).toBe("—");
    });

    it("reads Restricted for an item and shared folder the event names but the viewer cannot resolve", async () => {
      await render({
        row: row({
          cipherName: null,
          cipherId: "cipher-1",
          ruleName: null,
          collectionName: null,
          collectionId: "collection-1",
        }),
      });

      expect(text("item")).toBe("Restricted");
      expect(text("collection")).toBe("Restricted");
      expect(field("item").querySelector("span")?.getAttribute("title")).toBe(
        "You don't have access to this item.",
      );
      expect(field("collection").querySelector("span")?.getAttribute("title")).toBe(
        "You don't have access to this shared folder.",
      );
    });

    it("reads a dash when the event names no item or shared folder", async () => {
      await render({
        row: row({
          cipherName: null,
          cipherId: null,
          ruleName: null,
          collectionName: null,
          collectionId: null,
        }),
      });

      expect(text("item")).toBe("—");
      expect(text("collection")).toBe("—");
    });

    it("reads System rather than a dash for an automated event", async () => {
      await render({ row: row({ automated: true }), actor: null });

      expect(text("actor")).toBe("System");
    });

    it("renders an extension's new end as the duration", async () => {
      await render({
        row: row({
          kindLabelKey: "pamAuditKindAccessExtended",
          duration: null,
          exactWindow: null,
          extendedUntil: "2026-08-18T12:00:00.000Z",
        }),
      });

      expect(text("duration")).toContain("Extended to");
    });

    it("wraps a reason that offers no break opportunity", async () => {
      const unbroken = "Xk9Qw2Zr7Lm4Vb8Ns3Ty6Hj1Pd5Gf0Cx".repeat(13);

      await render({ row: row({ detail: unbroken }) });

      expect(text("detail")).toBe(unbroken);
      expect(field("detail").classList.contains("tw-break-words")).toBe(true);
    });
  });

  describe("absent values", () => {
    const EMPTY_ROW = row({
      actor: null,
      actorId: null,
      actorEmail: null,
      requester: null,
      requesterId: null,
      requesterEmail: null,
      cipherName: null,
      cipherId: null,
      collectionName: null,
      collectionId: null,
      ruleName: null,
      ruleId: null,
      targetSystemName: null,
      accessConnectorName: null,
      detail: null,
      ipAddress: null,
      deviceType: null,
      requestId: null,
      leaseId: null,
      duration: null,
      exactWindow: null,
      extendedUntil: null,
    });

    it.each([
      "actor",
      "requester",
      "item",
      "collection",
      "target-system",
      "access-connector",
      "duration",
      "window",
      "detail",
      "device",
      "ip-address",
      "request-id",
      "lease-id",
      "rule",
    ])("renders the muted em dash for an absent %s", async (name) => {
      await render({ row: EMPTY_ROW, actor: null, requester: null });

      expect(text(name)).toBe("—");
      expect(field(name).querySelector(".tw-text-muted")).not.toBeNull();
    });
  });

  describe("entity event history links", () => {
    it("opens the actor's event history from their name", async () => {
      await render();

      fixture.nativeElement.querySelector("#pam-audit-event-drawer_link_actor").click();

      expect(dialogService.open).toHaveBeenCalledTimes(1);
      expect(dialogData()).toEqual({
        entity: "user",
        entityId: "org-user-1",
        organizationId: ORGANIZATION_ID,
        name: "Ada",
        showUser: true,
      });
    });

    it("opens the requester's event history from their name", async () => {
      await render();

      fixture.nativeElement.querySelector("#pam-audit-event-drawer_link_requester").click();

      expect(dialogData()).toEqual({
        entity: "user",
        entityId: "org-user-2",
        organizationId: ORGANIZATION_ID,
        name: "Grace",
        showUser: true,
      });
    });

    it("opens the item's event history from its name", async () => {
      await render();

      fixture.nativeElement.querySelector("#pam-audit-event-drawer_link_item").click();

      expect(dialogData()).toEqual({
        entity: "cipher",
        entityId: "cipher-1",
        organizationId: ORGANIZATION_ID,
        name: "Prod database",
        showUser: true,
      });
    });

    it("leaves an identity the page could not resolve as plain text", async () => {
      await render({ actor: null, requester: null });

      expect(fixture.nativeElement.querySelector("#pam-audit-event-drawer_link_actor")).toBeNull();
      expect(
        fixture.nativeElement.querySelector("#pam-audit-event-drawer_link_requester"),
      ).toBeNull();
      expect(text("actor")).toContain("Ada");
    });

    // There is no entity-events dialog for an access rule.
    it("leaves a rule-named item as plain text", async () => {
      await render({
        row: row({ cipherName: null, cipherId: null, ruleName: "Production access" }),
      });

      expect(fixture.nativeElement.querySelector("#pam-audit-event-drawer_link_item")).toBeNull();
    });
  });

  describe("access rule", () => {
    const link = () => fixture.nativeElement.querySelector("#pam-audit-event-drawer_link_rule");

    it("names the rule rather than identifying it by uuid", async () => {
      await render();

      expect(text("rule")).toBe("Approval required");
      expect(text("rule")).not.toContain("rule-1");
    });

    it("links the name to the rule editor when the viewer administers rules", async () => {
      await render();

      expect(link().getAttribute("href")).toBe("/organizations/org-1/pam/access-rules/rule-1");
    });

    it("leaves a rule deletion's name as plain text", async () => {
      await render({ row: row({ kindLabelKey: "pamAuditKindRuleDeleted" }) });

      expect(link()).toBeNull();
      expect(text("rule")).toBe("Approval required");
    });

    it("leaves the name as plain text without the rules permission", async () => {
      await render({ canManageAccessRules: false });

      expect(link()).toBeNull();
      expect(text("rule")).toBe("Approval required");
    });

    it("closes the drawer before following the link out of it", async () => {
      await render();
      jest.spyOn(TestBed.inject(Router), "navigateByUrl").mockResolvedValue(true);

      link().click();

      expect(dialogRef.close).toHaveBeenCalled();
    });
  });

  describe("collection", () => {
    const link = () =>
      fixture.nativeElement.querySelector("#pam-audit-event-drawer_link_collection");

    it("links the name to the organization vault narrowed to that shared folder", async () => {
      await render();

      expect(link().getAttribute("href")).toBe(
        "/organizations/org-1/vault?sharedFolderId=collection-1",
      );
    });

    it("leaves the name as plain text without permission to open the vault", async () => {
      await render({ canViewCollections: false });

      expect(link()).toBeNull();
      expect(text("collection")).toBe("Production");
    });
  });

  describe("request and lease ids", () => {
    const copyButton = (name: string): HTMLElement =>
      fixture.nativeElement.querySelector(`#pam-audit-event-drawer_button_copy-${name}`);

    it.each([
      ["request-id", REQUEST_ID],
      ["lease-id", LEASE_ID],
    ])("shortens the %s to its first eight characters", async (name, id) => {
      await render();

      expect(text(name)).toBe(id.substring(0, 8));
      expect(text(name)).toHaveLength(8);
    });

    it.each([
      ["request-id", REQUEST_ID],
      ["lease-id", LEASE_ID],
    ])("copies the whole %s, not the short form", async (name, id) => {
      await render();

      copyButton(name).click();

      expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(id);
    });

    it.each(["request-id", "lease-id"])(
      "offers no copy affordance beside an absent %s",
      async (name) => {
        await render({ row: row({ requestId: null, leaseId: null }) });

        expect(text(name)).toBe("—");
        expect(copyButton(name)).toBeNull();
      },
    );
  });
});
