import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

// TabsModule uses browser observers not available in jsdom
global.ResizeObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));
global.IntersectionObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));

import { CollectionAdminService } from "@bitwarden/admin-console/common";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { buildTestOrganization } from "@bitwarden/common/spec";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { DIALOG_DATA, DialogRef, ToastService } from "@bitwarden/components";

import { GroupApiService } from "../../../core";
import { MemberActionsService } from "../../services";

import { ByLinkTabComponent } from "./by-link-tab.component";
import {
  InviteMembersDialogComponent,
  InviteMembersDialogParams,
} from "./invite-members-dialog.component";

@Component({
  selector: "app-by-link-tab",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class ByLinkTabStubComponent {
  readonly organizationId = input<string>();
  readonly disabled = input<boolean>();
}

const ORG_ID = "org-1" as OrganizationId;
const USER_ID = "user-1" as UserId;

interface Harness {
  fixture: ComponentFixture<InviteMembersDialogComponent>;
  component: InviteMembersDialogComponent;
  memberActionsService: MockProxy<MemberActionsService>;
  toastService: MockProxy<ToastService>;
}

interface HarnessOptions {
  seats?: number;
  occupiedSeatCount?: number;
  subscriptionChangesBlocked?: boolean;
  useInviteLinks?: boolean;
  membersV2Enabled?: boolean;
}

async function createComponent(options: HarnessOptions = {}): Promise<Harness> {
  const organization = buildTestOrganization({
    id: ORG_ID,
    seats: options.seats ?? 100,
    productTierType: ProductTierType.Enterprise,
    useGroups: false,
    useCustomPermissions: true,
    useInviteLinks: options.useInviteLinks ?? false,
  });

  const organizationService = mock<OrganizationService>();
  organizationService.organizations$.mockReturnValue(of([organization]));

  const accountService = mock<AccountService>();
  accountService.activeAccount$ = of({ id: USER_ID } as any);

  const collectionAdminService = mock<CollectionAdminService>();
  collectionAdminService.collectionAdminViews$.mockReturnValue(of([]));

  const i18nService = mock<I18nService>();
  i18nService.t.mockImplementation((key, ...args) => [key, ...args].join(" "));

  const toastService = mock<ToastService>();

  const configService = mock<ConfigService>();
  configService.getFeatureFlag$.mockReturnValue(of(false));
  configService.getFeatureFlag.mockImplementation(
    async (flag) => (options.membersV2Enabled ?? false) && flag === FeatureFlag.MembersTableV2,
  );

  const memberActionsService = mock<MemberActionsService>();
  memberActionsService.invite.mockResolvedValue({ success: true });

  const params: InviteMembersDialogParams = {
    organizationId: ORG_ID,
    isOnSecretsManagerStandalone: false,
    occupiedSeatCount: options.occupiedSeatCount ?? 0,
    subscriptionChangesBlocked: options.subscriptionChangesBlocked ?? false,
    allOrganizationUsers: [],
  };

  await TestBed.configureTestingModule({
    imports: [InviteMembersDialogComponent],
    providers: [
      { provide: DIALOG_DATA, useValue: params },
      { provide: DialogRef, useValue: mock<DialogRef>() },
      { provide: I18nService, useValue: i18nService },
      { provide: CollectionAdminService, useValue: collectionAdminService },
      { provide: GroupApiService, useValue: mock<GroupApiService>() },
      { provide: AccountService, useValue: accountService },
      { provide: OrganizationService, useValue: organizationService },
      { provide: ToastService, useValue: toastService },
      { provide: MemberActionsService, useValue: memberActionsService },
      { provide: ConfigService, useValue: configService },
    ],
  })
    .overrideComponent(InviteMembersDialogComponent, {
      remove: { imports: [ByLinkTabComponent] },
      add: { imports: [ByLinkTabStubComponent] },
    })
    .compileComponents();

  const fixture = TestBed.createComponent(InviteMembersDialogComponent);

  return { fixture, component: fixture.componentInstance, memberActionsService, toastService };
}

/** Reaches past `protected` the way the template does, to drive the emails control. */
function setEmails(component: InviteMembersDialogComponent, emails: string) {
  (component as any).formGroup.controls.emails.setValue(emails);
}

function emailsErrors(component: InviteMembersDialogComponent) {
  return (component as any).formGroup.controls.emails.errors;
}

function formDisabled(component: InviteMembersDialogComponent): boolean {
  return (component as any).formGroup.disabled;
}

function blockedCallout(fixture: ComponentFixture<InviteMembersDialogComponent>) {
  return fixture.nativeElement.querySelector(
    '[data-testid="subscription-changes-blocked-callout"]',
  );
}

/** Switches to the "By link" tab, the way clicking its label does. */
async function selectByLinkTab(fixture: ComponentFixture<InviteMembersDialogComponent>) {
  (fixture.componentInstance as any).selectedTabIndex.set(1);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

/** The blocked callout inside the "By link" tab's panel, ignoring the "By email" tab's own. */
function byLinkTabBlockedCallout(fixture: ComponentFixture<InviteMembersDialogComponent>) {
  const byLinkPanel = fixture.nativeElement.querySelectorAll("bit-tab-body")[1];
  return byLinkPanel.querySelector('[data-testid="subscription-changes-blocked-callout"]');
}

function byLinkTab(fixture: ComponentFixture<InviteMembersDialogComponent>) {
  return fixture.debugElement.query(By.directive(ByLinkTabStubComponent))
    .componentInstance as ByLinkTabStubComponent;
}

function invitedEmails(memberActionsService: MockProxy<MemberActionsService>): string[] {
  return memberActionsService.invite.mock.calls[0][1].emails;
}

describe("InviteMembersDialogComponent", () => {
  describe("submit", () => {
    it("sends the entered emails", async () => {
      const { component, memberActionsService } = await createComponent();

      setEmails(component, "user@bitwarden.com, user1@bitwarden.com");
      await component.submit();

      expect(invitedEmails(memberActionsService)).toEqual([
        "user@bitwarden.com",
        "user1@bitwarden.com",
      ]);
    });

    // A trailing comma is a common typo. Sending the resulting empty entry to the server fails the
    // whole invite with "Invalid Model State", so it's dropped instead.
    it("drops the empty entry left by a trailing comma", async () => {
      const { component, memberActionsService } = await createComponent();

      setEmails(component, "user@bitwarden.com, user1@bitwarden.com,");
      await component.submit();

      expect(invitedEmails(memberActionsService)).toEqual([
        "user@bitwarden.com",
        "user1@bitwarden.com",
      ]);
    });

    it("drops empty entries left by stray commas anywhere in the input", async () => {
      const { component, memberActionsService } = await createComponent();

      setEmails(component, ", user@bitwarden.com,, user1@bitwarden.com , ");
      await component.submit();

      expect(invitedEmails(memberActionsService)).toEqual([
        "user@bitwarden.com",
        "user1@bitwarden.com",
      ]);
    });

    it("does not invite when the input holds nothing but commas", async () => {
      const { component, memberActionsService } = await createComponent();

      setEmails(component, ",,");
      await component.submit();

      expect(memberActionsService.invite).not.toHaveBeenCalled();
    });
  });

  describe("when subscription changes are blocked", () => {
    it("shows the blocked callout and disables the form when no seats are left", async () => {
      const { fixture, component } = await createComponent({
        seats: 10,
        occupiedSeatCount: 10,
        subscriptionChangesBlocked: true,
      });
      fixture.detectChanges();

      expect(blockedCallout(fixture)).not.toBeNull();
      expect(formDisabled(component)).toBe(true);
    });

    it("does not invite when no seats are left", async () => {
      const { component, memberActionsService } = await createComponent({
        seats: 10,
        occupiedSeatCount: 10,
        subscriptionChangesBlocked: true,
      });

      setEmails(component, "user@bitwarden.com");
      await component.submit();

      expect(memberActionsService.invite).not.toHaveBeenCalled();
    });

    it("leaves the form enabled without the callout when seats are left", async () => {
      const { fixture, component } = await createComponent({
        seats: 10,
        occupiedSeatCount: 8,
        subscriptionChangesBlocked: true,
      });
      fixture.detectChanges();

      expect(blockedCallout(fixture)).toBeNull();
      expect(formDisabled(component)).toBe(false);
    });

    it("shows the seats-remaining hint when seats are left", async () => {
      const { fixture } = await createComponent({
        seats: 10,
        occupiedSeatCount: 8,
        subscriptionChangesBlocked: true,
      });
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain("inviteMultipleEmailsWithSeatLimit");
      expect(fixture.nativeElement.textContent).not.toContain("inviteMultipleEmailsNoSeatLimit");
    });

    it("shows an inline error when more emails are entered than seats are left", async () => {
      const { component } = await createComponent({
        seats: 10,
        occupiedSeatCount: 8,
        subscriptionChangesBlocked: true,
      });

      setEmails(component, "a@bitwarden.com, b@bitwarden.com, c@bitwarden.com");

      expect(emailsErrors(component)?.tooManyEmails?.message).toBe(
        "tooManyEmailsForRemainingSeatsWhileBlocked 2",
      );
    });
  });

  describe("By link tab when subscription changes are blocked", () => {
    it("shows the blocked callout when no seats are left", async () => {
      const { fixture } = await createComponent({
        seats: 10,
        occupiedSeatCount: 10,
        subscriptionChangesBlocked: true,
        useInviteLinks: true,
      });
      fixture.detectChanges();

      await selectByLinkTab(fixture);

      expect(byLinkTabBlockedCallout(fixture)).not.toBeNull();
    });

    it("disables the tab when no seats are left", async () => {
      const { fixture } = await createComponent({
        seats: 10,
        occupiedSeatCount: 10,
        subscriptionChangesBlocked: true,
        useInviteLinks: true,
      });
      fixture.detectChanges();

      await selectByLinkTab(fixture);

      expect(byLinkTab(fixture).disabled()).toBe(true);
    });

    it("leaves the tab enabled without the callout when seats are left", async () => {
      const { fixture } = await createComponent({
        seats: 10,
        occupiedSeatCount: 8,
        subscriptionChangesBlocked: true,
        useInviteLinks: true,
      });
      fixture.detectChanges();

      await selectByLinkTab(fixture);

      expect(byLinkTabBlockedCallout(fixture)).toBeNull();
      expect(byLinkTab(fixture).disabled()).toBe(false);
    });
  });

  describe("when subscription changes are not blocked", () => {
    it("shows the no-seat-limit hint on a dynamic-seat plan", async () => {
      const { fixture } = await createComponent({ seats: 10, occupiedSeatCount: 8 });
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain("inviteMultipleEmailsNoSeatLimit");
      expect(fixture.nativeElement.textContent).not.toContain("inviteMultipleEmailsWithSeatLimit");
    });

    it("leaves the form enabled without the callout when no seats are left", async () => {
      const { fixture, component } = await createComponent({
        seats: 10,
        occupiedSeatCount: 10,
        subscriptionChangesBlocked: false,
      });
      fixture.detectChanges();

      expect(blockedCallout(fixture)).toBeNull();
      expect(formDisabled(component)).toBe(false);
    });
  });

  describe("success toast", () => {
    it("counts the invites sent on Members v2", async () => {
      const { component, toastService } = await createComponent({ membersV2Enabled: true });

      setEmails(component, "user@bitwarden.com, user1@bitwarden.com");
      await component.submit();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "invitesSentToast 2",
      });
    });

    it("uses the singular copy for one invite on Members v2", async () => {
      const { component, toastService } = await createComponent({ membersV2Enabled: true });

      setEmails(component, "user@bitwarden.com");
      await component.submit();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "inviteSentToast",
      });
    });

    it("keeps the v1 copy when the flag is off", async () => {
      const { component, toastService } = await createComponent();

      setEmails(component, "user@bitwarden.com");
      await component.submit();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "invitedUsers",
      });
    });
  });
});
