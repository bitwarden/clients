import { NO_ERRORS_SCHEMA, computed } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { provideRouter } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { PamConnectivityService, PamUnreachableError } from "@bitwarden/bit-pam";
import type { AccessLeaseId, AccessRequestView } from "@bitwarden/bit-pam";
import {
  toApprovalRow,
  ApproverInboxService,
  ApproverRow,
  fromApprovalRow,
  fromManagedLease,
  fromUnstartedApproval,
  toManagedLeaseRow,
  WithdrawApprovalDialogComponent,
  emptyResolvedNames,
  REQUEST_STATUS_LOOK,
} from "@bitwarden/bit-pam-components";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  BitTableV2Component,
  DialogService,
  FilterControl,
  ToastService,
  TooltipDirective,
} from "@bitwarden/components";

import { stubTabWidth } from "../testing/stub-tab-width";

import { PamApprovalsTabComponent } from "./pam-approvals-tab.component";

const NOW = new Date("2026-08-17T12:00:00.000Z");
const MINUTE = 60_000;

const NAMES = {
  ...emptyResolvedNames(),
  cipherNameById: new Map([
    ["cipher-1", "Prod database"],
    ["cipher-2", "Billing API"],
  ]),
  collectionNameById: new Map([
    ["col-1", "Production"],
    ["col-2", "Staging"],
  ]),
  organizationNameById: new Map([["org-1", "Meridian Group"]]),
};

function accessRequest(overrides: Record<string, unknown> = {}): AccessRequestView {
  return {
    id: "req-1",
    cipherId: "cipher-1",
    collectionId: "col-1",
    organizationId: "org-1",
    requesterId: "user-1",
    status: "pending",
    leaseNotBefore: "2026-08-17T12:00:00.000Z",
    leaseNotAfter: "2026-08-17T13:00:00.000Z",
    reason: "prod incident",
    submittedAt: "2026-08-17T11:30:00.000Z",
    decisions: [],
    requesterName: "Grace",
    requesterEmail: "grace@example.com",
    ...overrides,
  } as unknown as AccessRequestView;
}

function pending(overrides: Record<string, unknown> = {}, canDecide = true): ApproverRow {
  return fromApprovalRow(toApprovalRow(accessRequest(overrides), NAMES, NOW, canDecide, "en-US"));
}

function ready(overrides: Record<string, unknown> = {}): ApproverRow {
  return fromUnstartedApproval(
    accessRequest({
      status: "approved",
      leaseNotBefore: "2026-08-18T09:00:00.000Z",
      leaseNotAfter: "2026-08-18T13:00:00.000Z",
      ...overrides,
    }),
    NAMES,
    "en-US",
  );
}

function active(overrides: Record<string, unknown> = {}): ApproverRow {
  const lease = toManagedLeaseRow(
    accessRequest({
      status: "approved",
      producedLeaseId: "lease-1",
      producedLeaseStatus: "active",
      leaseNotBefore: "2026-08-17T11:00:00.000Z",
      leaseNotAfter: "2026-08-17T14:00:00.000Z",
      ...overrides,
    }) as AccessRequestView & { producedLeaseId: AccessLeaseId },
    NAMES,
  );
  return fromManagedLease(lease, "en-US");
}

describe("PamApprovalsTabComponent", () => {
  let fixture: ComponentFixture<PamApprovalsTabComponent>;
  let inbox: {
    approverRows$: BehaviorSubject<ApproverRow[]>;
    cipherById$: BehaviorSubject<Map<string, CipherView>>;
    loading$: BehaviorSubject<boolean>;
    loadError$: BehaviorSubject<unknown | null>;
    decide: jest.Mock;
    revokeLease: jest.Mock;
    cancelApproval: jest.Mock;
    managedRequestParties: jest.Mock;
  };
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let tabWidth: ReturnType<typeof stubTabWidth>;
  let offline$: BehaviorSubject<boolean>;

  function create(): void {
    fixture = TestBed.createComponent(PamApprovalsTabComponent);
    fixture.detectChanges();
  }

  function query(selector: string): HTMLElement | null {
    return fixture.nativeElement.querySelector(selector) as HTMLElement | null;
  }

  function queryAll(selector: string): HTMLElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll(selector));
  }

  function text(element: Element | null): string {
    return (element?.textContent ?? "").replace(/\s+/g, " ").trim();
  }

  function headings(): string[] {
    return queryAll('[data-testid="approvals-table"] [role="columnheader"]').map(text);
  }

  /** The row ids in display order, read off the Item cells. */
  function rowOrder(): string[] {
    return queryAll('[data-testid^="approvals-cell-item-"]').map((cell) =>
      (cell.getAttribute("data-testid") ?? "").replace("approvals-cell-item-", ""),
    );
  }

  function table(): BitTableV2Component {
    return fixture.debugElement.query(By.directive(BitTableV2Component))
      .componentInstance as BitTableV2Component;
  }

  function filterControl(key: string): FilterControl {
    const control = table()
      .filterControls()
      .find((c) => c.key() === key);
    if (control == null) {
      throw new Error(`the ${key} control did not register`);
    }
    return control;
  }

  function setFilter(key: string, value: unknown): void {
    filterControl(key).setValue(value);
    fixture.detectChanges();
  }

  /** Lets a clicked action's confirm and mutation run; `whenStable` never settles under the ticker. */
  async function settle(): Promise<void> {
    await jest.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
  }

  function tick(ms: number): void {
    jest.advanceTimersByTime(ms);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    tabWidth = stubTabWidth(1200);

    inbox = {
      approverRows$: new BehaviorSubject<ApproverRow[]>([]),
      cipherById$: new BehaviorSubject(new Map<string, CipherView>()),
      loading$: new BehaviorSubject<boolean>(false),
      loadError$: new BehaviorSubject<unknown | null>(null),
      decide: jest.fn().mockResolvedValue(undefined),
      revokeLease: jest.fn().mockResolvedValue(undefined),
      cancelApproval: jest.fn().mockResolvedValue(undefined),
      managedRequestParties: jest.fn().mockReturnValue({
        requesterName: "Grace Hopper",
        organizationName: "Meridian Group",
      }),
    };
    dialogService = mock<DialogService>();
    toastService = mock<ToastService>();
    offline$ = new BehaviorSubject(false);

    await TestBed.configureTestingModule({
      imports: [PamApprovalsTabComponent, NoopAnimationsModule],
      providers: [
        { provide: ConfigService, useValue: { getFeatureFlag$: () => of(false) } },
        provideRouter([]),
        { provide: ApproverInboxService, useValue: inbox },
        { provide: DialogService, useValue: dialogService },
        { provide: ToastService, useValue: toastService },
        {
          provide: PamConnectivityService,
          useValue: { offline$, reconnected$: new BehaviorSubject<void>(undefined) },
        },
        { provide: LogService, useValue: mock<LogService>() },
        {
          // Echoes the key plus params, since I18nMockService throws on any key not given.
          provide: I18nService,
          useValue: {
            t: (key: string, ...args: unknown[]) =>
              [key, ...args.filter((a) => a != null)].join(" "),
          },
        },
      ],
    })
      // Stubs the vault favicon component, which pulls in environment/settings services this test
      // has no interest in.
      .overrideComponent(PamApprovalsTabComponent, { add: { schemas: [NO_ERRORS_SCHEMA] } })
      .compileComponents();
  });

  afterEach(() => {
    fixture?.destroy();
    tabWidth.restore();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("loading", () => {
    it("shows a skeleton table, hidden from assistive tech, once loading has run for a second", () => {
      inbox.loading$.next(true);

      create();

      const status = query('[data-testid="approvals-loading-status"]');
      expect(status?.getAttribute("role")).toBe("status");
      expect(status?.textContent?.trim()).toBe("");
      expect(query("bit-skeleton")).toBeNull();

      tick(1000);

      const skeleton = query('[data-testid="approvals-loading"]');
      expect(skeleton?.querySelector("bit-table-v2")?.getAttribute("aria-hidden")).toBe("true");
      expect(skeleton?.querySelectorAll("bit-skeleton-text").length).toBeGreaterThan(0);
      expect(status?.textContent).toContain("loading");
      expect(query('[data-testid="approvals-empty"]')).toBeNull();
    });

    it("never shows the skeleton when the rows arrive inside a second", () => {
      inbox.loading$.next(true);
      create();

      inbox.approverRows$.next([pending()]);
      inbox.loading$.next(false);
      tick(1000);

      expect(query('[data-testid="approvals-loading"]')).toBeNull();
      expect(rowOrder()).toEqual(["req-1"]);
    });

    it("announces the rows once a shown skeleton clears", () => {
      inbox.loading$.next(true);
      create();
      tick(1000);

      inbox.approverRows$.next([pending()]);
      inbox.loading$.next(false);
      tick(1000);

      expect(text(query('[data-testid="approvals-loading-status"]'))).toBe("pamApprovalsLoaded");
    });

    it("does not announce a load that failed as loaded", () => {
      inbox.loading$.next(true);
      create();
      tick(1000);

      inbox.loadError$.next(new Error("boom"));
      inbox.loading$.next(false);
      tick(1000);

      expect(text(query('[data-testid="approvals-loading-status"]'))).toBe("");
    });
  });

  describe("table", () => {
    it("shows the empty state when there is nothing to act on", () => {
      create();

      expect(query('[data-testid="approvals-empty"]')).not.toBeNull();
      expect(query('[data-testid="approvals-table"]')).toBeNull();
    });

    it("renders the five columns in order, with no reason column", () => {
      inbox.approverRows$.next([pending()]);

      create();

      expect(headings()).toEqual([
        "pamColumnItem",
        "pamColumnStatus",
        "pamInboxRequester",
        "pamColumnRequestedWindow",
        "pamColumnActions",
      ]);
    });

    it("drops the window first when the tab is too narrow for it, leaving the request page to carry it", () => {
      inbox.approverRows$.next([pending()]);
      tabWidth.setWidth(757);

      create();

      expect(headings()).toEqual([
        "pamColumnItem",
        "pamColumnStatus",
        "pamInboxRequester",
        "pamColumnActions",
      ]);

      tabWidth.setWidth(758);
      fixture.detectChanges();

      expect(headings()).toContain("pamColumnRequestedWindow");
    });

    it("fits Actions in the 633px the default 950px window leaves beside the side nav", () => {
      inbox.approverRows$.next([pending()]);
      tabWidth.setWidth(633);

      create();

      expect(headings()).toEqual([
        "pamColumnItem",
        "pamColumnStatus",
        "pamInboxRequester",
        "pamColumnActions",
      ]);
      expect(query('[data-testid="approvals-item-requester"]')).toBeNull();
    });

    it("drops the requester column next, naming the requester under the item", () => {
      inbox.approverRows$.next([pending()]);
      tabWidth.setWidth(597);

      create();

      expect(headings()).toEqual(["pamColumnItem", "pamColumnStatus", "pamColumnActions"]);
      expect(text(query('[data-testid="approvals-item-requester"]'))).toBe("Grace");

      tabWidth.setWidth(598);
      fixture.detectChanges();

      expect(headings()).toContain("pamInboxRequester");
      expect(query('[data-testid="approvals-item-requester"]')).toBeNull();
    });

    it("keeps Item, Status and Actions however narrow the tab gets", () => {
      inbox.approverRows$.next([pending()]);
      tabWidth.setWidth(283);

      create();

      expect(headings()).toEqual(["pamColumnItem", "pamColumnStatus", "pamColumnActions"]);
    });

    it("follows the tab's width, not the window's, as the side nav opens and closes", () => {
      inbox.approverRows$.next([pending()]);
      tabWidth.setWidth(283);
      create();

      tabWidth.setWidth(1000);
      fixture.detectChanges();

      expect(headings()).toEqual([
        "pamColumnItem",
        "pamColumnStatus",
        "pamInboxRequester",
        "pamColumnRequestedWindow",
        "pamColumnActions",
      ]);
    });

    it("does not repeat the requester under the item while its column shows", () => {
      inbox.approverRows$.next([pending()]);

      create();

      expect(query('[data-testid="approvals-item-requester"]')).toBeNull();
    });

    it("renders one row per request, in every stage", () => {
      inbox.approverRows$.next([
        pending({ id: "req-p" }),
        ready({ id: "req-r" }),
        active({ id: "req-a" }),
      ]);

      create();

      expect(rowOrder()).toEqual(["req-p", "req-r", "req-a"]);
    });

    it("badges each row with its stage", () => {
      inbox.approverRows$.next([
        pending({ id: "req-p" }),
        ready({ id: "req-r" }),
        active({ id: "req-a" }),
      ]);

      create();

      const badge = (id: string) =>
        query(`[data-testid="approvals-cell-status-${id}"] [data-testid^="access-state-badge-"]`);
      expect(badge("req-p")?.getAttribute("data-testid")).toBe("access-state-badge-pending");
      expect(badge("req-r")?.getAttribute("data-testid")).toBe("access-state-badge-ready");
      expect(badge("req-a")?.getAttribute("data-testid")).toBe("access-state-badge-active");
    });

    it("calls an unstarted grant Approved, not the requester's Ready to use", () => {
      // The approver has nothing to use; `historyDisplayStatus` already words it this way.
      inbox.approverRows$.next([ready({ id: "req-r" })]);

      create();

      const badge = query('[data-testid="approvals-cell-status-req-r"] bit-badge');
      expect(text(badge)).toContain("pamStatusApproved");
      expect(text(badge)).not.toContain("pamAccessBadgeReady");
    });

    it("shows the item, its shared folder, and links it to the request's detail dialog", () => {
      inbox.approverRows$.next([pending()]);

      create();

      const item = query('[data-testid="approvals-cell-item-req-1"]');
      expect(text(item)).toContain("Prod database");
      expect(text(item)).toContain("pamInboxInSharedFolder Production");
      expect(item?.querySelector('bit-icon[name="bwi-collection-shared"]')).not.toBeNull();
      expect(item?.querySelector("a")?.getAttribute("href")).toBe("/pam/requests/req-1");
    });

    it("shows the duration over the window, with the exact window on title", () => {
      inbox.approverRows$.next([ready()]);

      create();

      const cell = query('[data-testid="approvals-cell-window-req-1"]');
      expect(text(cell)).toContain("4 hours");
      expect(text(cell)).toMatch(/pamWindow\w+/);
      expect(cell?.querySelector("[title]")?.getAttribute("title")).toContain("–");
    });

    it("re-sorts by status when its header is clicked", () => {
      inbox.approverRows$.next([
        active({ id: "req-a" }),
        pending({ id: "req-p" }),
        ready({ id: "req-r" }),
      ]);
      create();

      const statusHeader = queryAll('[role="columnheader"]').find(
        (header) => text(header) === "pamColumnStatus",
      );
      statusHeader?.querySelector("button")?.click();
      fixture.detectChanges();

      expect(rowOrder()).toEqual(["req-p", "req-r", "req-a"]);
    });
  });

  describe("row actions", () => {
    it("offers a solid green approve and a solid red deny, with tooltips, only on a pending request", () => {
      inbox.approverRows$.next([pending()]);

      create();

      const approve = query('[data-testid="approvals-approve-req-1"]');
      const deny = query('[data-testid="approvals-deny-req-1"]');
      expect(approve?.getAttribute("aria-label")).toBe("pamApprovalsApproveRequest");
      expect(deny?.getAttribute("aria-label")).toBe("pamApprovalsDenyRequest");
      expect(approve?.querySelector(".bwi-check-circle")).not.toBeNull();
      expect(approve?.className).toContain("tw-bg-bg-success");
      expect(deny?.querySelector(".bwi-clear")).not.toBeNull();
      expect(deny?.className).toContain("tw-bg-bg-danger");
      expect(query('[data-testid="approvals-revoke-req-1"]')).toBeNull();
    });

    it("offers only withdraw approval on an approved request not yet started", () => {
      inbox.approverRows$.next([ready()]);

      create();

      const withdraw = query('[data-testid="approvals-withdraw-req-1"]');
      expect(withdraw?.getAttribute("aria-label")).toBe("pamInboxWithdrawApproval");
      expect(withdraw?.querySelector(".bwi-undo")).not.toBeNull();
      expect(withdraw?.className).toContain("tw-bg-bg-danger");
      expect(query('[data-testid="approvals-revoke-req-1"]')).toBeNull();
      expect(query('[data-testid="approvals-approve-req-1"]')).toBeNull();
      expect(query('[data-testid="approvals-deny-req-1"]')).toBeNull();
    });

    it("offers only revoke on a running lease", () => {
      inbox.approverRows$.next([active()]);

      create();

      const revoke = query('[data-testid="approvals-revoke-req-1"]');
      expect(revoke?.getAttribute("aria-label")).toBe("pamApprovalsRevokeAccess");
      // The glyph has to track the label, or the row reads as one action and renders another.
      expect(revoke?.querySelector(".bwi-subtract-circle")).not.toBeNull();
      expect(revoke?.className).toContain("tw-bg-bg-danger");
      expect(query('[data-testid="approvals-withdraw-req-1"]')).toBeNull();
      expect(query('[data-testid="approvals-approve-req-1"]')).toBeNull();
      expect(query('[data-testid="approvals-deny-req-1"]')).toBeNull();
    });

    it("reveals the actions on row hover or keyboard focus", () => {
      inbox.approverRows$.next([pending()]);

      create();

      const strip = query('[data-testid="approvals-approve-req-1"]')!.parentElement!;
      expect(strip.className).toContain("tw-opacity-[var(--bit-hover-reveal,1)]");
      expect(strip.closest("bit-row")?.className).toContain("[--bit-hover-reveal:0]");
    });

    it("disables both decisions on the caller's own request, saying why", () => {
      inbox.approverRows$.next([pending({}, false)]);

      create();

      expect(query('[data-testid="approvals-approve-req-1"]')?.getAttribute("aria-label")).toBe(
        "pamInboxCannotApproveOwn",
      );
      // aria-disabled rather than disabled, so the buttons stay hoverable for their tooltips.
      expect(query('[data-testid="approvals-approve-req-1"]')?.getAttribute("aria-disabled")).toBe(
        "true",
      );
      expect(query('[data-testid="approvals-deny-req-1"]')?.getAttribute("aria-disabled")).toBe(
        "true",
      );
    });

    it.each(["approve", "deny"] as const)(
      "records a %s through the decide dialog, with the verdict it closed on",
      async (verdict) => {
        dialogService.open.mockReturnValue({
          closed: of({ confirmed: true, verdict, comment: "ok" }),
        } as never);
        inbox.approverRows$.next([pending()]);
        create();

        query(`[data-testid="approvals-${verdict}-req-1"]`)?.click();
        await settle();

        expect(dialogService.open).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ data: expect.objectContaining({ verdict }) }),
        );
        expect(inbox.decide).toHaveBeenCalledWith("req-1", verdict, "ok");
        expect(toastService.showToast).toHaveBeenCalledWith(
          expect.objectContaining({ variant: "success" }),
        );
      },
    );

    it("records nothing when the decide dialog is dismissed", async () => {
      dialogService.open.mockReturnValue({ closed: of(undefined) } as never);
      inbox.approverRows$.next([pending()]);
      create();

      query('[data-testid="approvals-approve-req-1"]')?.click();
      await settle();

      expect(inbox.decide).not.toHaveBeenCalled();
    });

    it("asks for a reason before withdrawing an approval not yet started, then sends it", async () => {
      dialogService.open.mockReturnValue({
        closed: of({ confirmed: true, reason: "Approved by mistake" }),
      } as never);
      inbox.approverRows$.next([ready()]);
      create();

      query('[data-testid="approvals-withdraw-req-1"]')?.click();
      await settle();

      expect(dialogService.open).toHaveBeenCalledWith(WithdrawApprovalDialogComponent, {
        data: expect.objectContaining({
          itemName: "Prod database",
          organizationName: "Meridian Group",
          collectionName: "Production",
          requesterName: "Grace Hopper",
        }),
      });
      expect(inbox.cancelApproval).toHaveBeenCalledWith("req-1", "Approved by mistake");
      expect(inbox.revokeLease).not.toHaveBeenCalled();
    });

    it("does not withdraw the approval when the dialog is dismissed", async () => {
      dialogService.open.mockReturnValue({ closed: of(undefined) } as never);
      inbox.approverRows$.next([ready()]);
      create();

      query('[data-testid="approvals-withdraw-req-1"]')?.click();
      await settle();

      expect(inbox.cancelApproval).not.toHaveBeenCalled();
    });

    it("ends a running lease, once confirmed", async () => {
      dialogService.openSimpleDialog.mockResolvedValue(true);
      inbox.approverRows$.next([active()]);
      create();

      query('[data-testid="approvals-revoke-req-1"]')?.click();
      await settle();

      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({ title: { key: "pamApprovalsRevokeAccess" } }),
      );
      expect(inbox.revokeLease).toHaveBeenCalledWith("req-1", "lease-1");
      expect(inbox.cancelApproval).not.toHaveBeenCalled();
    });

    it("does nothing when the revoke confirm is dismissed", async () => {
      dialogService.openSimpleDialog.mockResolvedValue(false);
      inbox.approverRows$.next([active()]);
      create();

      query('[data-testid="approvals-revoke-req-1"]')?.click();
      await settle();

      expect(inbox.revokeLease).not.toHaveBeenCalled();
    });
  });

  describe("row lifecycle", () => {
    it("drops a lease once its window closes, with no server push", () => {
      inbox.approverRows$.next([
        pending({ id: "req-p" }),
        active({ id: "req-a", leaseNotAfter: new Date(NOW.getTime() + 2000).toISOString() }),
      ]);
      create();

      expect(rowOrder()).toEqual(["req-p", "req-a"]);

      tick(3000);

      expect(rowOrder()).toEqual(["req-p"]);
    });

    it("drops an approval whose window ends unstarted", () => {
      inbox.approverRows$.next([
        ready({
          leaseNotBefore: new Date(NOW.getTime() - MINUTE).toISOString(),
          leaseNotAfter: new Date(NOW.getTime() + 2000).toISOString(),
        }),
      ]);
      create();

      tick(3000);

      expect(query('[data-testid="approvals-empty"]')).not.toBeNull();
    });

    it("runs no clock with nothing to watch", () => {
      const setInterval = jest.spyOn(window, "setInterval");
      inbox.approverRows$.next([]);

      create();

      expect(setInterval.mock.calls.filter(([, delay]: unknown[]) => delay === 1000)).toHaveLength(
        0,
      );
    });

    it("re-reads the requested window as the clock moves past its start", () => {
      // Built once per load, so a window that opens mid-session would otherwise keep reading as
      // its original from-to range.
      const row = pending({
        id: "req-opening",
        leaseNotBefore: new Date(NOW.getTime() + 2000).toISOString(),
        leaseNotAfter: new Date(NOW.getTime() + 60 * MINUTE).toISOString(),
      });
      inbox.approverRows$.next([row]);
      create();

      const cell = () => text(query('[data-testid="approvals-cell-window-req-opening"]'));
      expect(cell()).not.toContain("pamWindowOpenUntil");

      tick(3000);

      // Past its start, the window reads as its end alone.
      expect(cell()).toContain("pamWindowOpenUntil");
    });

    it("drops a pending request once its own window closes", () => {
      // The server refuses a decision past the window, so Approve and Deny must not outlive it.
      inbox.approverRows$.next([
        pending({ id: "req-open" }),
        pending({
          id: "req-closing",
          leaseNotAfter: new Date(NOW.getTime() + 2000).toISOString(),
        }),
      ]);
      create();

      expect(rowOrder()).toEqual(expect.arrayContaining(["req-open", "req-closing"]));

      tick(3000);

      expect(rowOrder()).not.toContain("req-closing");
    });
  });

  describe("toolbar", () => {
    beforeEach(() => {
      inbox.approverRows$.next([
        pending({ id: "req-p" }),
        ready({ id: "req-r", collectionId: "col-2", requesterName: "Ada", cipherId: "cipher-2" }),
        active({ id: "req-a" }),
        active({
          id: "req-e",
          producedLeaseId: "lease-2",
          requesterName: "Ada",
          leaseNotAfter: new Date(NOW.getTime() + 4 * MINUTE).toISOString(),
        }),
      ]);
    });

    it("offers search plus multi-select Status, Shared folders and Requester chips", () => {
      create();

      const chips = queryAll("bit-filter-menu");
      expect(chips.map((chip) => chip.getAttribute("key"))).toEqual([
        "status",
        "collection",
        "requester",
      ]);
      expect(chips.every((chip) => chip.hasAttribute("multiple"))).toBe(true);
      expect(filterControl("search")).toBeDefined();
    });

    it("words the ready option as the badge beside it does", () => {
      create();

      const ready = fixture.componentInstance["statusOptions"].find((o) => o.value === "ready");
      expect(ready?.label).toBe("pamStatusApproved");
    });

    it("takes each status option tile from the table it shares with My requests", () => {
      create();

      expect(
        fixture.componentInstance["statusOptions"].map((option) => [option.value, option.iconTile]),
      ).toEqual([
        ["pending", REQUEST_STATUS_LOOK.pending.tile],
        ["ready", REQUEST_STATUS_LOOK.ready.tile],
        ["inUse", REQUEST_STATUS_LOOK.inUse.tile],
        ["endingSoon", REQUEST_STATUS_LOOK.endingSoon.tile],
      ]);
    });

    it("counts the rows the filters leave", () => {
      create();

      expect(table().filteredCount()).toBe(4);

      setFilter("requester", ["Ada"]);

      expect(table().filteredCount()).toBe(2);
    });

    it("filters by search term across item, shared folder and requester", () => {
      create();

      setFilter("search", "billing");

      expect(rowOrder()).toEqual(["req-r"]);
    });

    it("splits running leases into in use and ending soon by the live clock", () => {
      create();

      setFilter("status", ["endingSoon"]);
      expect(rowOrder()).toEqual(["req-e"]);

      setFilter("status", ["inUse"]);
      expect(rowOrder()).toEqual(["req-a"]);
    });

    it("ORs the options within a filter", () => {
      create();

      setFilter("status", ["pending", "ready"]);

      expect(rowOrder()).toEqual(["req-p", "req-r"]);
    });

    it("reads the clock only while a status is selected, so idle chips do not recount each tick", () => {
      create();
      // Captured outside the probe, since `rows()` tracks the clock itself and would mask this.
      const tab = fixture.componentInstance;
      const row = tab["rows"]().find((r) => r.kind === "active")!;

      const runs = { unfiltered: 0, byStatus: 0 };
      const probe = (key: keyof typeof runs, values: Record<string, unknown>) =>
        TestBed.runInInjectionContext(() =>
          computed(() => {
            runs[key]++;
            return tab["rowMatchesFilter"](row, values);
          }),
        );

      const unfiltered = probe("unfiltered", {});
      const byStatus = probe("byStatus", { status: ["inUse"] });
      unfiltered();
      byStatus();

      tick(2000);
      unfiltered();
      byStatus();

      // No Status chip set, so the filter never touched `nowMs()` and nothing invalidated it.
      expect(runs.unfiltered).toBe(1);
      // With one set, the clock is a real dependency and the tick re-ran it.
      expect(runs.byStatus).toBeGreaterThan(1);
    });

    it("ANDs across filters", () => {
      create();

      setFilter("requester", ["Ada"]);
      setFilter("collection", ["Production"]);

      expect(rowOrder()).toEqual(["req-e"]);
    });

    it("counts each status option against the current rows", () => {
      create();

      expect(table().optionCount("status", ["pending"])).toBe(1);
      expect(table().optionCount("status", ["inUse"])).toBe(1);
      expect(table().optionCount("status", ["endingSoon"])).toBe(1);
      expect(table().optionCount("collection", ["Staging"])).toBe(1);
    });

    it("keeps the toolbar up and says so when the filters match nothing", () => {
      create();

      setFilter("search", "nothing matches this");

      expect(query('[data-testid="approvals-no-results"]')).not.toBeNull();
      expect(query("bit-table-toolbar")).not.toBeNull();
      expect(query('[data-testid="approvals-empty"]')).toBeNull();
    });
  });

  describe("offline", () => {
    const ACTIONS: ReadonlyArray<readonly [string, () => ApproverRow, string, string]> = [
      ["Approve", () => pending(), "approvals-approve-req-1", "pamApprovalsApproveRequest"],
      ["Deny", () => pending(), "approvals-deny-req-1", "pamApprovalsDenyRequest"],
      ["Withdraw", () => ready(), "approvals-withdraw-req-1", "pamInboxWithdrawApproval"],
      ["Revoke", () => active(), "approvals-revoke-req-1", "pamApprovalsRevokeAccess"],
    ];

    function tooltipOf(testId: string): string {
      return fixture.debugElement
        .query(By.css(`[data-testid="${testId}"]`))
        .injector.get(TooltipDirective)
        .tooltipContent()
        .trim();
    }

    it.each(ACTIONS)("enables %s online, with its own label as the tooltip", (_, row, id, key) => {
      inbox.approverRows$.next([row()]);
      create();

      expect(query(`[data-testid="${id}"]`)?.getAttribute("aria-disabled")).toBeNull();
      expect(tooltipOf(id)).toBe(key);
    });

    it.each(ACTIONS)("disables %s offline, saying why, and opens nothing", async (_, row, id) => {
      inbox.approverRows$.next([row()]);
      create();

      offline$.next(true);
      fixture.detectChanges();
      query(`[data-testid="${id}"]`)?.click();
      await settle();

      expect(query(`[data-testid="${id}"]`)?.getAttribute("aria-disabled")).toBe("true");
      expect(tooltipOf(id)).toBe("pamOfflineTooltip");
      expect(dialogService.open).not.toHaveBeenCalled();
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
    });

    it("toasts the connectivity failure when a decision never reaches the server", async () => {
      dialogService.open.mockReturnValue({
        closed: of({ confirmed: true, verdict: "approve", comment: undefined }),
      } as never);
      inbox.decide.mockRejectedValue(new PamUnreachableError("timeout"));
      inbox.approverRows$.next([pending()]);
      create();

      query('[data-testid="approvals-approve-req-1"]')?.click();
      await settle();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        message: "pamServerUnreachable",
      });
    });

    it("keeps the server's own wording for a refusal the server sent", async () => {
      dialogService.open.mockReturnValue({
        closed: of({ confirmed: true, verdict: "approve", comment: undefined }),
      } as never);
      inbox.decide.mockRejectedValue(
        new Error(
          'Received error message from server: [409] {"message":"This request has already been resolved."}',
        ),
      );
      inbox.approverRows$.next([pending()]);
      create();

      query('[data-testid="approvals-approve-req-1"]')?.click();
      await settle();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        message: "pamInboxDecisionNoLongerPending",
      });
    });
  });
});
