import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, input, output } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { ActivatedRoute, convertToParamMap, ParamMap, Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, Observable, of, Subject, throwError } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { PlanType, ProductTierType } from "@bitwarden/common/billing/enums";
import { OrganizationSubscriptionResponse } from "@bitwarden/common/billing/models/response/organization-subscription.response";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { DialogService, ToastService } from "@bitwarden/components";
import { SubscriptionCardActions, SubscriptionPreview } from "@bitwarden/subscription";

import { HeaderModule } from "../../layouts/header/header.module";
import { OrganizationBillingClient } from "../clients";
import {
  OffboardingSurveyComponent,
  OffboardingSurveyDialogResultType,
} from "../shared/offboarding-survey.component";

import { AdjustSubscription } from "./adjust-subscription.component";
import {
  ChurnMitigationOfferDialogComponent,
  ChurnMitigationOfferDialogResultType,
} from "./churn-mitigation-offer-dialog.component";
import { OrganizationSubscriptionCloudComponent } from "./organization-subscription-cloud.component";
import { OrganizationSubscriptionDataService } from "./organization-subscription-data.service";
import { PrivilegedControlsAdjustSubscriptionComponent } from "./privileged-controls-adjust-subscription.component";
import { PrivilegedControlsPurchaseComponent } from "./privileged-controls-purchase.component";
import * as restartSubscriptionDialog from "./restart-subscription-dialog.component";
import { RestartSubscriptionDialogResultType } from "./restart-subscription-dialog.component";
import { SecretsManagerAdjustSubscriptionComponent } from "./sm-adjust-subscription.component";
import { SecretsManagerSubscribeStandaloneComponent } from "./sm-subscribe-standalone.component";
import { OrganizationScheduledPriceIncreaseWarningComponent } from "./warnings/components";

// Stub for <app-header> (WebHeaderComponent) so tests don't pull in its route/DI tree.
@Component({
  selector: "app-header",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockWebHeaderComponent {
  readonly title = input<string>();
  readonly icon = input<string>();
}

// Stubs for the management-section child components, which otherwise pull heavy DI (e.g.
// PlatformUtilsService) into detectChanges. They let the management block render harmlessly.
@Component({
  selector: "app-adjust-subscription",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockAdjustSubscriptionComponent {
  readonly seatPrice = input<unknown>();
  readonly organizationId = input<unknown>();
  readonly interval = input<unknown>();
  readonly currentSeatCount = input<unknown>();
  readonly maxAutoscaleSeats = input<unknown>();
  readonly disabled = input<unknown>();
  readonly onAdjusted = output<void>();
}

@Component({
  selector: "sm-subscribe-standalone",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockSmSubscribeStandaloneComponent {
  readonly plan = input<unknown>();
  readonly organization = input<unknown>();
  readonly customerDiscount = input<unknown>();
  readonly disabled = input<unknown>();
  readonly onSubscribe = output<void>();
}

@Component({
  selector: "billing-privileged-controls-purchase",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPrivilegedControlsPurchaseComponent {
  readonly plan = input<unknown>();
  readonly organizationId = input<unknown>();
  readonly customerDiscount = input<unknown>();
  readonly passwordManagerSeats = input<unknown>();
  readonly passwordManagerMaxAutoscaleSeats = input<unknown>();
  readonly disabled = input<unknown>();
  readonly purchased = output<void>();
}

@Component({
  selector: "app-sm-adjust-subscription",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockSmAdjustSubscriptionComponent {
  readonly organizationId = input<unknown>();
  readonly options = input<unknown>();
  readonly disabled = input<unknown>();
  readonly onAdjusted = output<void>();
}

@Component({
  selector: "app-privileged-controls-adjust-subscription",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPrivilegedControlsAdjustSubscriptionComponent {
  readonly organizationId = input<unknown>();
  readonly options = input<unknown>();
  readonly disabled = input<unknown>();
  readonly adjusted = output<void>();
}

@Component({
  selector: "app-organization-scheduled-price-increase-warning",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockScheduledPriceIncreaseWarningComponent {
  readonly organization = input<unknown>();
}

describe("OrganizationSubscriptionCloudComponent", () => {
  let component: OrganizationSubscriptionCloudComponent;
  let fixture: ComponentFixture<OrganizationSubscriptionCloudComponent>;
  let dataService: jest.Mocked<OrganizationSubscriptionDataService>;
  let i18nService: jest.Mocked<I18nService>;
  let activatedRoute: {
    snapshot: { params: Record<string, string> };
    queryParamMap: Observable<ParamMap>;
  };
  let router: jest.Mocked<Router>;
  let platformUtilsService: jest.Mocked<PlatformUtilsService>;
  let configService: jest.Mocked<ConfigService>;
  let openRestartDialog: jest.SpyInstance;

  const buildOrganization = (overrides: Partial<Organization> = {}): Organization =>
    ({
      id: "org-123",
      name: "Test Org",
      // The default fixture is an independent owner; the resolver reads the isOwner getter in
      // production, so the fixture must carry it for showSubscription to resolve.
      isOwner: true,
      canViewSubscription: true,
      canEditSubscription: false,
      selfHost: false,
      hasProvider: false,
      useSecretsManager: false,
      productTierType: ProductTierType.Teams,
      ...overrides,
    }) as Organization;

  const buildSubscriptionResponse = (
    overrides: Partial<OrganizationSubscriptionResponse> = {},
  ): OrganizationSubscriptionResponse =>
    ({
      id: "org-123",
      planType: PlanType.TeamsAnnually,
      seats: 10,
      maxAutoscaleSeats: 20,
      maxStorageGb: 10,
      storageGb: 5,
      storageName: "5 GB",
      smSeats: 3,
      maxAutoscaleSmSeats: 5,
      maxAutoscaleSmServiceAccounts: 10,
      smServiceAccounts: 60,
      smServiceAccountsGrace: 0,
      pamSeats: 15,
      maxAutoscalePamSeats: undefined,
      isOnPamSalesInitiatedTrial: false,
      customerDiscount: null,
      plan: {
        type: PlanType.TeamsAnnually,
        nameLocalizationKey: "teams",
        name: "Teams",
        isAnnual: true,
        productTier: ProductTierType.Teams,
        PasswordManager: {
          hasAdditionalSeatsOption: true,
          seatPrice: 4,
          additionalStoragePricePerGb: 0.5,
        },
        SecretsManager: {
          hasAdditionalSeatsOption: true,
          seatPrice: 6,
          baseServiceAccount: 50,
          additionalPricePerServiceAccount: 0.5,
        },
        PrivilegedControls: {
          seatPrice: 5,
        },
      },
      subscription: {
        cancelled: false,
        cancelAtEndDate: false,
        status: "active",
        cancelledDate: null,
        periodEndDate: "2026-01-01",
        items: [],
      },
      ...overrides,
    }) as OrganizationSubscriptionResponse;

  const mockSubscriptionPreview: SubscriptionPreview = {
    status: "active",
    cart: {
      passwordManager: { seats: { translationKey: "pm-seat", quantity: 5, cost: 1000 } },
      cadence: "annually",
      estimatedTax: 0,
    },
  } as SubscriptionPreview;

  /** Sets the data-service returns then constructs the component. Skips change detection by default
   * so the retained-section child components are not instantiated (they have their own DI). */
  const createComponent = (options?: {
    organization?: Organization;
    subscription?: OrganizationSubscriptionResponse | null;
    hasBillingSyncToken?: boolean;
    resoldOrganizationSeatsRemaining?: number | null;
    govMode?: boolean;
    detectChanges?: boolean;
  }) => {
    Object.defineProperty(dataService, "govMode$", {
      value: of(options?.govMode ?? false),
      configurable: true,
    });
    dataService.organization$.mockReturnValue(of(options?.organization ?? buildOrganization()));
    dataService.organizationSubscription$.mockReturnValue(
      of(options?.subscription === undefined ? buildSubscriptionResponse() : options.subscription),
    );
    dataService.hasBillingSyncToken$.mockReturnValue(of(options?.hasBillingSyncToken ?? false));
    dataService.resoldOrganizationSeatsRemaining$.mockReturnValue(
      of(options?.resoldOrganizationSeatsRemaining ?? null),
    );

    fixture = TestBed.createComponent(OrganizationSubscriptionCloudComponent);
    component = fixture.componentInstance;
    if (options?.detectChanges) {
      fixture.detectChanges();
    }
    return component;
  };

  afterEach(() => {
    openRestartDialog.mockRestore();
  });

  beforeEach(async () => {
    dataService = mock<OrganizationSubscriptionDataService>();
    dataService.getSubscriptionPreview.mockResolvedValue(mockSubscriptionPreview);

    i18nService = mock<I18nService>();
    i18nService.t = jest.fn((key: string) => key);

    activatedRoute = {
      snapshot: { params: { organizationId: "org-123" } },
      queryParamMap: of(convertToParamMap({})),
    };
    router = mock<Router>();
    // RouterLink's reactive router state subscribes to router events; the bare mock leaves it
    // undefined, which crashes any template that renders an <a [routerLink]>.
    router.events = new Subject();
    platformUtilsService = mock<PlatformUtilsService>();
    configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(false));
    openRestartDialog = jest
      .spyOn(restartSubscriptionDialog, "openRestartSubscriptionDialog")
      .mockReturnValue({
        closed: of(RestartSubscriptionDialogResultType.Submitted),
      } as ReturnType<typeof restartSubscriptionDialog.openRestartSubscriptionDialog>);

    await TestBed.configureTestingModule({
      imports: [OrganizationSubscriptionCloudComponent],
      providers: [
        { provide: OrganizationSubscriptionDataService, useValue: dataService },
        { provide: I18nService, useValue: i18nService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: ValidationService, useValue: mock<ValidationService>() },
        { provide: ApiService, useValue: mock<ApiService>() },
        {
          provide: OrganizationApiServiceAbstraction,
          useValue: mock<OrganizationApiServiceAbstraction>(),
        },
        { provide: OrganizationBillingClient, useValue: mock<OrganizationBillingClient>() },
        { provide: ActivatedRoute, useValue: activatedRoute },
        { provide: Router, useValue: router },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: ConfigService, useValue: configService },
        DatePipe,
        { provide: AccountService, useValue: mock<AccountService>() },
      ],
    });

    TestBed.overrideComponent(OrganizationSubscriptionCloudComponent, {
      remove: {
        imports: [
          HeaderModule,
          AdjustSubscription,
          SecretsManagerSubscribeStandaloneComponent,
          SecretsManagerAdjustSubscriptionComponent,
          PrivilegedControlsAdjustSubscriptionComponent,
          OrganizationScheduledPriceIncreaseWarningComponent,
          PrivilegedControlsPurchaseComponent,
        ],
      },
      add: {
        imports: [
          MockWebHeaderComponent,
          MockAdjustSubscriptionComponent,
          MockSmSubscribeStandaloneComponent,
          MockSmAdjustSubscriptionComponent,
          MockPrivilegedControlsAdjustSubscriptionComponent,
          MockScheduledPriceIncreaseWarningComponent,
          MockPrivilegedControlsPurchaseComponent,
        ],
      },
    });

    await TestBed.compileComponents();
  });

  it("should create", () => {
    createComponent({ detectChanges: true });
    expect(component).toBeTruthy();
  });

  it("should initialize data services with the organization id", async () => {
    createComponent({ detectChanges: true });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(dataService.organization$).toHaveBeenCalledWith("org-123");
    expect(dataService.organizationSubscription$).toHaveBeenCalledWith("org-123");
    expect(dataService.hasBillingSyncToken$).toHaveBeenCalledWith("org-123");
    expect(dataService.resoldOrganizationSeatsRemaining$).toHaveBeenCalledWith("org-123");
  });

  it("should populate the organization and subscription signals", async () => {
    createComponent({ detectChanges: true });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.organization()?.id).toBe("org-123");
    expect(component.organizationSubscription()?.id).toBe("org-123");
  });

  it("should load the subscription preview via resource", async () => {
    createComponent({ detectChanges: true });
    await fixture.whenStable();
    expect(dataService.getSubscriptionPreview).toHaveBeenCalledWith("org-123");
    expect(component.subscriptionPreview.status()).toBe("resolved");
  });

  it("should compose the card title from plan name and cadence", async () => {
    createComponent({ detectChanges: true });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.cardTitle()).toBe("organizationSubscriptionCardTitle");
    expect(i18nService.t).toHaveBeenCalledWith(
      "organizationSubscriptionCardTitle",
      "teams",
      "annualLower",
    );
  });

  it("should return a null card title when the subscription is absent", () => {
    createComponent({ subscription: null });
    expect(component.cardTitle()).toBeNull();
  });

  describe("pending annual upgrade", () => {
    it("exposes the pending annual upgrade for the notice callout", async () => {
      const effectiveDate = new Date("2026-09-17T00:00:00.000Z");
      createComponent({
        subscription: buildSubscriptionResponse({
          pendingAnnualUpgrade: {
            plan: { isAnnual: true },
            lineItems: [],
            effectiveDate,
          },
        } as any),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component.pendingAnnualUpgrade()?.effectiveDate).toEqual(effectiveDate);
    });

    it("has no pending annual upgrade when none is scheduled", () => {
      createComponent();

      expect(component.pendingAnnualUpgrade()).toBeUndefined();
    });
  });

  describe("access visibility", () => {
    it("shows the subscription section when the org can view it", () => {
      createComponent({ organization: buildOrganization({ canViewSubscription: true }) });
      expect(component.access()?.showSubscription).toBe(true);
    });

    it("shows self-host when the plan allows self-hosting", () => {
      createComponent({
        organization: buildOrganization({ selfHost: true }),
      });
      expect(component.access()?.showSelfHost).toBe(true);
    });

    it("shows the provider-managed section for billable-provider-managed orgs", () => {
      createComponent({
        organization: buildOrganization({ hasProvider: true, hasBillableProvider: true }),
      });
      expect(component.access()?.showProviderManagedBilling).toBe(true);
    });

    it("shows the plan and status details for a resold organization owner", async () => {
      createComponent({
        organization: buildOrganization({
          canViewSubscription: false,
          hasProvider: true,
          hasReseller: true,
          isOwner: true,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
      expect(text).toContain("Teams");
      expect(text).toContain("active");
      expect(text).toContain("Jan 1, 2026");
    });

    it("shows the plan and status details for a resold organization provider user", async () => {
      createComponent({
        organization: buildOrganization({
          canViewSubscription: false,
          hasProvider: true,
          hasReseller: true,
          isProviderUser: true,
          isOwner: true,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
      expect(text).toContain("Teams");
      expect(text).toContain("active");
      expect(text).toContain("Jan 1, 2026");
    });

    it("enables billing sync only for enterprise", () => {
      createComponent({
        organization: buildOrganization({ productTierType: ProductTierType.Enterprise }),
      });
      expect(component.access()?.canUseBillingSync).toBe(true);
    });
  });

  describe("cancellation state", () => {
    it("treats a subscription that cancels at period end as cancelled or pending cancellation", async () => {
      createComponent({
        subscription: buildSubscriptionResponse({
          subscription: { cancelAtEndDate: true, cancelled: false, status: "active" } as any,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.isSubscriptionCanceledOrPendingCancellation()).toBe(true);
    });

    it("treats an already cancelled subscription as cancelled or pending cancellation", async () => {
      createComponent({
        subscription: buildSubscriptionResponse({
          subscription: { cancelled: true, cancelAtEndDate: true } as any,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.isSubscriptionCanceledOrPendingCancellation()).toBe(true);
    });

    it("does not treat an active subscription as cancelled", () => {
      createComponent();
      expect(component.isSubscriptionCanceledOrPendingCancellation()).toBe(false);
    });

    it("hides the storage and cancellation buttons for a cancelled subscription", async () => {
      createComponent({
        organization: buildOrganization({ canEditSubscription: true }),
        subscription: buildSubscriptionResponse({
          subscription: {
            cancelled: true,
            status: "active",
            cancelAtEndDate: false,
            cancelledDate: null,
            periodEndDate: "2026-01-01",
            items: [],
          } as any,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent ?? "";
      // The storage section remains (usage is informational), but its action buttons are gated.
      expect(text).toContain("storage");
      expect(text).not.toContain("addStorage");
      expect(text).not.toContain("removeStorage");
      expect(text).not.toContain("cancelSubscription");
      expect(text).toContain("additionalOptions");
    });
  });

  describe("cancelSubscription", () => {
    const churnOffer = {
      couponId: "CHURN25",
      percentOff: 25,
      duration: "repeating",
      durationInMonths: 12,
      name: "Loyalty Discount",
    } as any;

    let dialogService: jest.Mocked<DialogService>;
    let billingClient: jest.Mocked<OrganizationBillingClient>;
    let reload: jest.SpyInstance;

    const dialogRef = (result: unknown) => ({ closed: of(result) }) as any;
    const openedDialogs = () => dialogService.open.mock.calls.map(([dialog]) => dialog);

    const createLoaded = async (subscription?: OrganizationSubscriptionResponse | null) => {
      createComponent({ subscription, detectChanges: true });
      await fixture.whenStable();
      fixture.detectChanges();
      reload = jest.spyOn(component.organizationSubscriptionResource, "reload");
    };

    beforeEach(() => {
      dialogService = TestBed.inject(DialogService) as jest.Mocked<DialogService>;
      billingClient = TestBed.inject(
        OrganizationBillingClient,
      ) as jest.Mocked<OrganizationBillingClient>;
    });

    describe("when the organization is offered a churn mitigation offer", () => {
      beforeEach(async () => {
        billingClient.getChurnOffer.mockResolvedValue(churnOffer);
        await createLoaded();
      });

      it("opens only the churn offer dialog, with the plan details, and nothing else when it is closed", async () => {
        dialogService.open.mockReturnValue(dialogRef(ChurnMitigationOfferDialogResultType.Closed));

        await component.cancelSubscription();

        expect(billingClient.getChurnOffer).toHaveBeenCalledWith("org-123");
        expect(openedDialogs()).toEqual([ChurnMitigationOfferDialogComponent]);
        expect(dialogService.open.mock.calls[0][1]).toEqual({
          data: expect.objectContaining({
            organizationId: "org-123",
            offer: churnOffer,
            planName: "Teams",
            isAnnual: true,
          }),
        });
        expect(reload).not.toHaveBeenCalled();
      });

      it("refreshes without opening the survey when the offer is accepted", async () => {
        dialogService.open.mockReturnValue(
          dialogRef(ChurnMitigationOfferDialogResultType.Accepted),
        );

        await component.cancelSubscription();

        expect(openedDialogs()).toEqual([ChurnMitigationOfferDialogComponent]);
        expect(reload).toHaveBeenCalled();
      });

      it("opens the offboarding survey after the offer is declined", async () => {
        dialogService.open
          .mockReturnValueOnce(dialogRef(ChurnMitigationOfferDialogResultType.Declined))
          .mockReturnValueOnce(dialogRef(OffboardingSurveyDialogResultType.Closed));

        await component.cancelSubscription();

        expect(openedDialogs()).toEqual([
          ChurnMitigationOfferDialogComponent,
          OffboardingSurveyComponent,
        ]);
      });

      it("refreshes when the survey is submitted after declining the offer", async () => {
        dialogService.open
          .mockReturnValueOnce(dialogRef(ChurnMitigationOfferDialogResultType.Declined))
          .mockReturnValueOnce(dialogRef(OffboardingSurveyDialogResultType.Submitted));

        await component.cancelSubscription();

        expect(reload).toHaveBeenCalled();
      });

      it("does not refresh when the survey is closed after declining the offer", async () => {
        dialogService.open
          .mockReturnValueOnce(dialogRef(ChurnMitigationOfferDialogResultType.Declined))
          .mockReturnValueOnce(dialogRef(OffboardingSurveyDialogResultType.Closed));

        await component.cancelSubscription();

        expect(reload).not.toHaveBeenCalled();
      });
    });

    describe("when the organization is not offered a churn mitigation offer", () => {
      beforeEach(async () => {
        billingClient.getChurnOffer.mockResolvedValue(null);
        await createLoaded();
      });

      it("opens the offboarding survey directly with the plan details", async () => {
        dialogService.open.mockReturnValue(dialogRef(OffboardingSurveyDialogResultType.Closed));

        await component.cancelSubscription();

        expect(billingClient.getChurnOffer).toHaveBeenCalledWith("org-123");
        expect(openedDialogs()).toEqual([OffboardingSurveyComponent]);
        expect(dialogService.open.mock.calls[0][1]).toEqual({
          data: {
            type: "Organization",
            id: "org-123",
            plan: PlanType.TeamsAnnually,
            productTier: ProductTierType.Teams,
          },
        });
      });

      it("refreshes when the survey is submitted", async () => {
        dialogService.open.mockReturnValue(dialogRef(OffboardingSurveyDialogResultType.Submitted));

        await component.cancelSubscription();

        expect(reload).toHaveBeenCalled();
      });

      it("does not refresh when the survey is closed", async () => {
        dialogService.open.mockReturnValue(dialogRef(OffboardingSurveyDialogResultType.Closed));

        await component.cancelSubscription();

        expect(reload).not.toHaveBeenCalled();
      });
    });

    it("does nothing when the subscription has not loaded", async () => {
      await createLoaded(null);

      await component.cancelSubscription();

      expect(billingClient.getChurnOffer).not.toHaveBeenCalled();
      expect(dialogService.open).not.toHaveBeenCalled();
    });
  });

  describe("sponsored subscription", () => {
    it("detects a sponsored subscription from its items", async () => {
      createComponent({
        subscription: buildSubscriptionResponse({
          subscription: { items: [{ sponsoredSubscriptionItem: true }], cancelled: false } as any,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.isSponsoredSubscription()).toBe(true);
    });
  });

  describe("change plan gating", () => {
    it("hides the change-plan button for enterprise plans", () => {
      createComponent({
        subscription: buildSubscriptionResponse({
          plan: { productTier: ProductTierType.Enterprise } as any,
        }),
      });
      expect(component.showChangePlanButton()).toBe(false);
    });

    it("shows the change-plan button for non-enterprise active plans", async () => {
      createComponent({ detectChanges: true });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.showChangePlanButton()).toBe(true);
    });

    it("hides the change-plan button when the subscription is cancelled", () => {
      createComponent({
        subscription: buildSubscriptionResponse({ subscription: { cancelled: true } as any }),
      });
      expect(component.showChangePlanButton()).toBe(false);
    });

    it("still shows the change-plan button for a cancelled free plan", async () => {
      createComponent({
        subscription: buildSubscriptionResponse({
          plan: { productTier: ProductTierType.Free } as any,
          subscription: { cancelled: true } as any,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.showChangePlanButton()).toBe(true);
    });
  });

  describe("secrets manager sections", () => {
    it("shows Secrets Manager subscribe when editable and SM is not yet in use", async () => {
      createComponent({
        organization: buildOrganization({ canEditSubscription: true, useSecretsManager: false }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.showSecretsManagerSubscribe()).toBe(true);
    });

    it("shows Secrets Manager adjust when SM is in use and editable", async () => {
      createComponent({
        organization: buildOrganization({ canEditSubscription: true, useSecretsManager: true }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.showAdjustSecretsManager()).toBe(true);
    });

    it("hides Secrets Manager subscribe when the subscription is cancelled", () => {
      createComponent({
        organization: buildOrganization({ canEditSubscription: true, useSecretsManager: false }),
        subscription: buildSubscriptionResponse({ subscription: { cancelled: true } as any }),
      });
      expect(component.showSecretsManagerSubscribe()).toBe(false);
    });

    it("hides Secrets Manager adjust when the subscription is cancelled", () => {
      createComponent({
        organization: buildOrganization({ canEditSubscription: true, useSecretsManager: true }),
        subscription: buildSubscriptionResponse({ subscription: { cancelled: true } as any }),
      });
      expect(component.showAdjustSecretsManager()).toBe(false);
    });
  });

  describe("seat adjustment gating", () => {
    it("blocks seat adjustment for an sm-standalone discount", () => {
      createComponent({
        organization: buildOrganization({ canEditSubscription: true }),
        subscription: buildSubscriptionResponse({
          customerDiscount: { id: "sm-standalone" } as any,
        }),
      });
      expect(component.canAdjustPasswordManagerSeats()).toBe(false);
    });

    it("allows seat adjustment for an editable active subscription", async () => {
      createComponent({
        organization: buildOrganization({ canEditSubscription: true }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.canAdjustPasswordManagerSeats()).toBe(true);
    });

    it("blocks seat adjustment when the subscription is cancelled", () => {
      createComponent({
        organization: buildOrganization({ canEditSubscription: true }),
        subscription: buildSubscriptionResponse({ subscription: { cancelled: true } as any }),
      });
      expect(component.canAdjustPasswordManagerSeats()).toBe(false);
    });
  });

  describe("derived view state", () => {
    it("applies a percentage discount to the seat price", async () => {
      createComponent({
        subscription: buildSubscriptionResponse({ customerDiscount: { percentOff: 25 } as any }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.seatPrice()).toBe(3); // 4 - 25%
    });

    it("computes storage usage percentage", async () => {
      createComponent({ detectChanges: true }); // 5 of 10 GB
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.storagePercentage()).toBe(50);
    });

    it("builds Secrets Manager options from the subscription", async () => {
      createComponent({ detectChanges: true });
      await fixture.whenStable();
      fixture.detectChanges();
      const options = component.smOptions();
      expect(options?.seatCount).toBe(3);
      expect(options?.additionalServiceAccounts).toBe(10); // 60 - 50 base - 0 grace
      expect(options?.interval).toBe("year");
    });

    it("subtracts grace service accounts from the billable additional count", async () => {
      createComponent({
        subscription: buildSubscriptionResponse({ smServiceAccountsGrace: 7 }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
      const options = component.smOptions();
      expect(options?.additionalServiceAccounts).toBe(3); // 60 - 50 base - 7 grace
      expect(options?.graceServiceAccounts).toBe(7);
    });

    it("titles the card from the current plan when no annual upgrade is pending", async () => {
      createComponent({ detectChanges: true });
      await fixture.whenStable();
      fixture.detectChanges();
      component.cardTitle();

      expect(i18nService.t).toHaveBeenCalledWith(
        "organizationSubscriptionCardTitle",
        "teams",
        "annualLower",
      );
    });

    it("titles the card from the current plan even when an annual upgrade is pending", async () => {
      createComponent({
        subscription: buildSubscriptionResponse({
          pendingAnnualUpgrade: {
            plan: { nameLocalizationKey: "enterprise", isAnnual: true },
            lineItems: [],
            effectiveDate: "2026-10-01",
          },
        } as any),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
      component.cardTitle();

      expect(i18nService.t).toHaveBeenCalledWith(
        "organizationSubscriptionCardTitle",
        "teams",
        "annualLower",
      );
    });
  });

  describe("self-serve blocked", () => {
    const pendingCancellationSubscription = {
      cancelled: false,
      cancelAtEndDate: true,
      status: "active",
      cancelledDate: null,
      periodEndDate: "2026-01-01",
      items: [],
    } as any;

    const enableFlags = () =>
      configService.getFeatureFlag$.mockImplementation(
        (flag) => of(flag === FeatureFlag.PamBillingSupport || flag === FeatureFlag.Pam) as any,
      );

    const render = async (options: {
      subscriptionChangesBlocked: boolean;
      organization?: Organization;
      subscription?: Partial<OrganizationSubscriptionResponse>;
    }) => {
      createComponent({
        organization: options.organization ?? buildOrganization({ canEditSubscription: true }),
        subscription: buildSubscriptionResponse({
          subscriptionChangesBlocked: options.subscriptionChangesBlocked,
          ...options.subscription,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
    };

    /** Renders an organization that shows the three adjust controls. */
    const renderAdjustControls = (subscriptionChangesBlocked: boolean) => {
      enableFlags();
      return render({
        subscriptionChangesBlocked,
        organization: buildOrganization({
          canEditSubscription: true,
          useSecretsManager: true,
          usePam: true,
        }),
      });
    };

    /** Renders an Enterprise organization that shows the subscribe and purchase controls. */
    const renderPurchaseControls = (subscriptionChangesBlocked: boolean) => {
      enableFlags();
      const base = buildSubscriptionResponse();
      return render({
        subscriptionChangesBlocked,
        organization: buildOrganization({
          canEditSubscription: true,
          useSecretsManager: false,
          usePam: false,
          productTierType: ProductTierType.Enterprise,
        }),
        subscription: {
          planType: PlanType.EnterpriseAnnually,
          plan: {
            ...base.plan,
            productTier: ProductTierType.Enterprise,
          } as OrganizationSubscriptionResponse["plan"],
        },
      });
    };

    const childDisabled = (type: new (...args: any[]) => { disabled: () => unknown }) =>
      (
        fixture.debugElement.query((el) => el.componentInstance instanceof type)
          .componentInstance as { disabled: () => unknown }
      ).disabled();

    const buttonByText = (text: string): HTMLButtonElement =>
      Array.from(fixture.nativeElement.querySelectorAll("button") as HTMLButtonElement[]).find(
        (button) => button.textContent?.trim() === text,
      )!;

    const isDisabled = (button: HTMLButtonElement) =>
      button.getAttribute("aria-disabled") === "true";

    const blockedCallout = (): HTMLElement | null =>
      fixture.nativeElement.querySelector('[data-testid="subscription-changes-blocked-callout"]');

    it("shows the scheduled-update copy in a warning callout when subscriptionChangesBlocked", async () => {
      await render({ subscriptionChangesBlocked: true });

      expect(blockedCallout()?.textContent).toContain("subscriptionChangesBlocked");
    });

    it("replaces the usual subscription copy with the callout when subscriptionChangesBlocked", async () => {
      await render({ subscriptionChangesBlocked: true });

      expect(fixture.nativeElement.textContent).not.toContain("annualSubscriptionUserSeatsMessage");
    });

    it("is not blocked when no subscription is loaded", async () => {
      createComponent({ subscription: null, detectChanges: true });
      await fixture.whenStable();

      expect(component.subscriptionChangesBlocked()).toBe(false);
    });

    it("passes disabled to every adjustment control when subscriptionChangesBlocked", async () => {
      await renderAdjustControls(true);

      expect([
        childDisabled(MockAdjustSubscriptionComponent),
        childDisabled(MockSmAdjustSubscriptionComponent),
        childDisabled(MockPrivilegedControlsAdjustSubscriptionComponent),
      ]).toEqual([true, true, true]);
    });

    it("passes disabled to the subscribe and purchase controls when subscriptionChangesBlocked", async () => {
      await renderPurchaseControls(true);

      expect([
        childDisabled(MockSmSubscribeStandaloneComponent),
        childDisabled(MockPrivilegedControlsPurchaseComponent),
      ]).toEqual([true, true]);
    });

    it("disables Change plan and storage buttons when subscriptionChangesBlocked", async () => {
      await render({ subscriptionChangesBlocked: true });

      expect(
        ["changeBillingPlan", "addStorage", "removeStorage"].map((text) =>
          isDisabled(buttonByText(text)),
        ),
      ).toEqual([true, true, true]);
    });

    it("leaves Cancel subscription enabled when subscriptionChangesBlocked", async () => {
      await render({ subscriptionChangesBlocked: true });

      expect(isDisabled(buttonByText("cancelSubscription"))).toBe(false);
    });

    it("disables the Reinstate call to action when subscriptionChangesBlocked", async () => {
      dataService.getSubscriptionPreview.mockResolvedValue({
        ...mockSubscriptionPreview,
        cancelAt: new Date("2026-01-01"),
      } as SubscriptionPreview);

      await render({
        subscriptionChangesBlocked: true,
        subscription: { subscription: pendingCancellationSubscription },
      });

      expect(isDisabled(buttonByText("keepSubscription"))).toBe(true);
    });

    describe("renders as today when subscriptionChangesBlocked is false", () => {
      it("shows the usual subscription copy", async () => {
        await render({ subscriptionChangesBlocked: false });

        expect(fixture.nativeElement.textContent).toContain("annualSubscriptionUserSeatsMessage");
      });

      it("does not show the blocked callout", async () => {
        await render({ subscriptionChangesBlocked: false });

        expect(blockedCallout()).toBeNull();
      });

      it("leaves the adjustment controls enabled", async () => {
        await renderAdjustControls(false);

        expect([
          childDisabled(MockAdjustSubscriptionComponent),
          childDisabled(MockSmAdjustSubscriptionComponent),
          childDisabled(MockPrivilegedControlsAdjustSubscriptionComponent),
        ]).toEqual([false, false, false]);
      });

      it("leaves the subscribe and purchase controls enabled", async () => {
        await renderPurchaseControls(false);

        expect([
          childDisabled(MockSmSubscribeStandaloneComponent),
          childDisabled(MockPrivilegedControlsPurchaseComponent),
        ]).toEqual([false, false]);
      });

      it("leaves Change plan and storage buttons enabled", async () => {
        await render({ subscriptionChangesBlocked: false });

        expect(
          ["changeBillingPlan", "addStorage", "removeStorage"].map((text) =>
            isDisabled(buttonByText(text)),
          ),
        ).toEqual([false, false, false]);
      });

      it("leaves the Reinstate call to action enabled", async () => {
        dataService.getSubscriptionPreview.mockResolvedValue({
          ...mockSubscriptionPreview,
          cancelAt: new Date("2026-01-01"),
        } as SubscriptionPreview);

        await render({
          subscriptionChangesBlocked: false,
          subscription: { subscription: pendingCancellationSubscription },
        });

        expect(isDisabled(buttonByText("keepSubscription"))).toBe(false);
      });
    });
  });

  describe("card action handling", () => {
    it("reinstates on the reinstate action", () => {
      createComponent();
      const reinstate = jest.spyOn(component, "reinstate").mockResolvedValue();
      component.handleCardAction(SubscriptionCardActions.ReinstateSubscription);
      expect(reinstate).toHaveBeenCalled();
    });

    it("opens change plan on the upgrade action", () => {
      createComponent();
      const changePlan = jest.spyOn(component, "changePlan").mockResolvedValue();
      component.handleCardAction(SubscriptionCardActions.UpgradePlan);
      expect(changePlan).toHaveBeenCalledTimes(1);
    });

    it("routes the resubscribe action through resubscribe", () => {
      createComponent();
      const resubscribe = jest.spyOn(component, "resubscribe").mockResolvedValue();
      component.handleCardAction(SubscriptionCardActions.Resubscribe);
      expect(resubscribe).toHaveBeenCalledTimes(1);
    });

    it("navigates to billing history on the manage-invoices action", () => {
      createComponent();
      component.handleCardAction(SubscriptionCardActions.ManageInvoices);
      expect(router.navigate).toHaveBeenCalledWith(["../history"], { relativeTo: activatedRoute });
    });

    it("navigates to payment details on the update-payment action", () => {
      createComponent();
      component.handleCardAction(SubscriptionCardActions.UpdatePayment);
      expect(router.navigate).toHaveBeenCalledWith(["../payment-details"], {
        relativeTo: activatedRoute,
      });
    });

    it("opens the contact page on the contact-support action", () => {
      createComponent();
      component.handleCardAction(SubscriptionCardActions.ContactSupport);
      expect(platformUtilsService.launchUri).toHaveBeenCalledWith("https://bitwarden.com/contact/");
    });
  });

  describe("preview failure", () => {
    it("shows the error card when the preview cannot be loaded", async () => {
      dataService.getSubscriptionPreview.mockRejectedValue(new Error("billing unavailable"));

      createComponent({
        organization: buildOrganization({ canEditSubscription: true }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component.subscriptionPreview.status()).toBe("error");
      expect(fixture.nativeElement.textContent).toContain("subscriptionDetailsNotLoading");
      expect(fixture.nativeElement.querySelector("billing-subscription-card")).toBeNull();
    });

    it("reloads the preview when Refresh is clicked", async () => {
      dataService.getSubscriptionPreview.mockRejectedValue(new Error("billing unavailable"));

      createComponent({
        organization: buildOrganization({ canEditSubscription: true }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      const reload = jest.spyOn(component.subscriptionPreview, "reload");
      fixture.nativeElement.querySelector("button").click();

      expect(reload).toHaveBeenCalled();
    });

    it("keeps rendering the management section when the preview fails", async () => {
      dataService.getSubscriptionPreview.mockRejectedValue(new Error("billing unavailable"));

      createComponent({
        organization: buildOrganization({ canViewSubscription: true, canEditSubscription: true }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      // The preview drives only the card; the management block is an independent `@if` fed by the
      // organization subscription API, so a failed preview shows the error card AND the block.
      expect(component.subscriptionPreview.status()).toBe("error");
      expect(fixture.nativeElement.textContent).toContain("subscriptionDetailsNotLoading");
      expect(fixture.nativeElement.textContent).toContain("manageSubscription");
    });

    it("shows the error card when the subscription cannot be loaded", async () => {
      createComponent({ organization: buildOrganization({ canEditSubscription: true }) });
      dataService.organizationSubscription$.mockReturnValue(
        throwError(() => new Error("billing unavailable")),
      );
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component.organizationSubscriptionResource.status()).toBe("error");
      expect(fixture.nativeElement.textContent).toContain("subscriptionDetailsNotLoading");
    });

    it("recovers the subscription when Refresh is clicked", async () => {
      createComponent({ organization: buildOrganization({ canEditSubscription: true }) });
      dataService.organizationSubscription$.mockReturnValue(
        throwError(() => new Error("billing unavailable")),
      );
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const reload = jest.spyOn(component.organizationSubscriptionResource, "reload");
      fixture.nativeElement.querySelector("button").click();

      expect(reload).toHaveBeenCalled();
    });
  });

  describe("subscription preview gating", () => {
    it("fetches the preview when the user can view the subscription", async () => {
      createComponent({ detectChanges: true });
      await fixture.whenStable();

      expect(dataService.getSubscriptionPreview).toHaveBeenCalledWith("org-123");
    });

    it("does not fetch the preview for a resold organization owner", async () => {
      createComponent({
        organization: buildOrganization({
          canViewSubscription: false,
          hasProvider: true,
          hasReseller: true,
          isOwner: true,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();

      expect(dataService.getSubscriptionPreview).not.toHaveBeenCalled();
    });

    it("does not fetch the preview for a provider user", async () => {
      createComponent({
        organization: buildOrganization({
          canViewSubscription: false,
          hasProvider: true,
          hasBillableProvider: true,
          isProviderUser: true,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();

      expect(dataService.getSubscriptionPreview).not.toHaveBeenCalled();
    });
  });

  describe("privileged controls section", () => {
    it("renders the section when the preview cart carries one", async () => {
      dataService.getSubscriptionPreview.mockResolvedValue({
        ...mockSubscriptionPreview,
        cart: {
          ...mockSubscriptionPreview.cart,
          privilegedControls: {
            seats: { translationKey: "membersLower", quantity: 4, cost: 20 },
          },
        },
      } as SubscriptionPreview);

      createComponent({
        organization: buildOrganization({ canEditSubscription: true }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      const section = fixture.nativeElement.querySelector("#privileged-controls");
      expect(section).not.toBeNull();
      expect(section.textContent).toContain("privilegedControls");
      expect(
        fixture.nativeElement.querySelector("#privileged-controls-members").textContent,
      ).toContain("4");
    });

    it("renders no section when the preview cart carries none", async () => {
      createComponent({
        organization: buildOrganization({ canEditSubscription: true }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector("billing-subscription-card")).not.toBeNull();
      expect(fixture.nativeElement.querySelector("#privileged-controls")).toBeNull();
    });
  });

  describe("privileged controls purchase gating", () => {
    const buildEligibleOrganization = (overrides: Partial<Organization> = {}) =>
      buildOrganization({
        canEditSubscription: true,
        usePam: false,
        productTierType: ProductTierType.Enterprise,
        ...overrides,
      });

    const buildEnterpriseSubscription = (
      planOverrides: Record<string, unknown> = {},
      overrides: Partial<OrganizationSubscriptionResponse> = {},
    ) => {
      const base = buildSubscriptionResponse();
      return buildSubscriptionResponse({
        planType: PlanType.EnterpriseAnnually,
        plan: {
          ...base.plan,
          productTier: ProductTierType.Enterprise,
          PrivilegedControls: { seatPrice: 120 },
          ...planOverrides,
        } as OrganizationSubscriptionResponse["plan"],
        ...overrides,
      });
    };

    const mockFlags = (billing: boolean, pam: boolean) =>
      configService.getFeatureFlag$.mockImplementation(
        (flag) =>
          of(
            (flag === FeatureFlag.PamBillingSupport && billing) ||
              (flag === FeatureFlag.Pam && pam),
          ) as any,
      );

    beforeEach(() => mockFlags(true, true));

    /** Renders and waits for the subscription resource so each gate is evaluated on loaded data. */
    const render = async (options: {
      organization: Organization;
      subscription: OrganizationSubscriptionResponse;
    }) => {
      createComponent({ ...options, detectChanges: true });
      await fixture.whenStable();
      expect(component.organizationSubscription()).not.toBeNull();
    };

    it("shows the purchase block for an eligible Enterprise organization", async () => {
      await render({
        organization: buildEligibleOrganization(),
        subscription: buildEnterpriseSubscription(),
      });
      expect(component.showPrivilegedControlsPurchase()).toBe(true);
    });

    it("hides it when the billing flag is off", async () => {
      mockFlags(false, true);
      await render({
        organization: buildEligibleOrganization(),
        subscription: buildEnterpriseSubscription(),
      });
      expect(component.showPrivilegedControlsPurchase()).toBe(false);
    });

    it("hides it when the PAM product flag is off", async () => {
      mockFlags(true, false);
      await render({
        organization: buildEligibleOrganization(),
        subscription: buildEnterpriseSubscription(),
      });
      expect(component.showPrivilegedControlsPurchase()).toBe(false);
    });

    it("hides it when the organization already has Privileged Controls", async () => {
      await render({
        organization: buildEligibleOrganization({ usePam: true }),
        subscription: buildEnterpriseSubscription({}, { usePam: true }),
      });
      expect(component.showPrivilegedControlsPurchase()).toBe(false);
    });

    it("hides it when the server reports Privileged Controls before the local organization syncs", async () => {
      await render({
        organization: buildEligibleOrganization({ usePam: false }),
        subscription: buildEnterpriseSubscription({}, { usePam: true }),
      });
      expect(component.showPrivilegedControlsPurchase()).toBe(false);
    });

    it("hides it for a non-Enterprise plan", async () => {
      await render({
        organization: buildEligibleOrganization(),
        subscription: buildEnterpriseSubscription({ productTier: ProductTierType.Teams }),
      });
      expect(component.showPrivilegedControlsPurchase()).toBe(false);
    });

    it("hides it when the plan has no Privileged Controls pricing", async () => {
      await render({
        organization: buildEligibleOrganization(),
        subscription: buildEnterpriseSubscription({ PrivilegedControls: null }),
      });
      expect(component.showPrivilegedControlsPurchase()).toBe(false);
    });

    it("hides it when the subscription is cancelled", async () => {
      await render({
        organization: buildEligibleOrganization(),
        subscription: buildEnterpriseSubscription({}, { subscription: { cancelled: true } as any }),
      });
      expect(component.showPrivilegedControlsPurchase()).toBe(false);
    });

    it("hides it when the organization has a provider", async () => {
      await render({
        organization: buildEligibleOrganization({ hasProvider: true }),
        subscription: buildEnterpriseSubscription(),
      });
      expect(component.showPrivilegedControlsPurchase()).toBe(false);
    });

    it("passes the Password Manager seats and seat limit to the purchase block", async () => {
      await render({
        organization: buildEligibleOrganization(),
        subscription: buildEnterpriseSubscription({}, { seats: 25, maxAutoscaleSeats: 40 }),
      });
      fixture.detectChanges();

      const block: MockPrivilegedControlsPurchaseComponent = fixture.debugElement.query(
        By.directive(MockPrivilegedControlsPurchaseComponent),
      ).componentInstance;
      expect(block.passwordManagerSeats()).toBe(25);
      expect(block.passwordManagerMaxAutoscaleSeats()).toBe(40);
    });

    const moreFromBitwardenHeadings = (): HTMLElement[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll("h3")).filter(
        (heading) => heading.textContent?.trim() === "moreFromBitwarden",
      );

    it("shows its own More from Bitwarden heading when Secrets Manager subscribe is hidden", async () => {
      await render({
        organization: buildEligibleOrganization({ useSecretsManager: true }),
        subscription: buildEnterpriseSubscription(),
      });
      fixture.detectChanges();
      expect(moreFromBitwardenHeadings().length).toBe(1);
    });

    it("leaves the More from Bitwarden heading to Secrets Manager subscribe when it is shown", async () => {
      await render({
        organization: buildEligibleOrganization({ useSecretsManager: false }),
        subscription: buildEnterpriseSubscription(),
      });
      fixture.detectChanges();
      expect(component.showSecretsManagerSubscribe()).toBe(true);
      expect(moreFromBitwardenHeadings().length).toBe(0);
    });
  });

  describe("privileged controls adjust gating", () => {
    const enablePamBillingSupport = () =>
      configService.getFeatureFlag$.mockImplementation(
        (flag) => of(flag === FeatureFlag.PamBillingSupport) as any,
      );

    const renderAdjust = async (options?: {
      organization?: Organization;
      subscription?: OrganizationSubscriptionResponse;
    }) => {
      createComponent({
        organization:
          options?.organization ?? buildOrganization({ canEditSubscription: true, usePam: true }),
        subscription: options?.subscription,
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
    };

    const adjustElement = () =>
      fixture.nativeElement.querySelector("app-privileged-controls-adjust-subscription");

    beforeEach(() => enablePamBillingSupport());

    it("shows the adjust block for an active Privileged Controls subscription", async () => {
      await renderAdjust();

      expect(component.showAdjustPrivilegedControls()).toBe(true);
      expect(adjustElement()).not.toBeNull();
    });

    it("hides the adjust block when the feature flag is off", async () => {
      configService.getFeatureFlag$.mockReturnValue(of(false));

      await renderAdjust();

      expect(configService.getFeatureFlag$).toHaveBeenCalledWith(FeatureFlag.PamBillingSupport);
      expect(component.showAdjustPrivilegedControls()).toBe(false);
      expect(adjustElement()).toBeNull();
    });

    it("hides the adjust block when the organization does not use Privileged Controls", async () => {
      await renderAdjust({
        organization: buildOrganization({ canEditSubscription: true, usePam: false }),
      });

      expect(component.showAdjustPrivilegedControls()).toBe(false);
      expect(adjustElement()).toBeNull();
    });

    it("hides the adjust block when the plan has no Privileged Controls pricing", async () => {
      const subscription = buildSubscriptionResponse();
      subscription.plan = { ...subscription.plan, PrivilegedControls: undefined } as any;

      await renderAdjust({ subscription });

      expect(component.showAdjustPrivilegedControls()).toBe(false);
      expect(adjustElement()).toBeNull();
    });

    it("hides the adjust block when the organization has no Privileged Controls seats", async () => {
      await renderAdjust({ subscription: buildSubscriptionResponse({ pamSeats: undefined }) });

      expect(component.showAdjustPrivilegedControls()).toBe(false);
      expect(adjustElement()).toBeNull();
    });

    it("hides the adjust block during a sales-initiated Privileged Controls trial", async () => {
      await renderAdjust({
        subscription: buildSubscriptionResponse({ isOnPamSalesInitiatedTrial: true }),
      });

      expect(component.showAdjustPrivilegedControls()).toBe(false);
      expect(adjustElement()).toBeNull();
    });

    it("shows the adjust block when the server omits the sales-initiated trial flag", async () => {
      await renderAdjust({
        subscription: buildSubscriptionResponse({ isOnPamSalesInitiatedTrial: undefined }),
      });

      expect(component.showAdjustPrivilegedControls()).toBe(true);
      expect(adjustElement()).not.toBeNull();
    });

    it("hides the adjust block when the subscription is cancelled", async () => {
      await renderAdjust({
        subscription: buildSubscriptionResponse({
          subscription: { cancelled: true, items: [] } as any,
        }),
      });

      expect(component.showAdjustPrivilegedControls()).toBe(false);
      expect(adjustElement()).toBeNull();
    });

    it("hides the adjust block when the subscription is pending cancellation", async () => {
      await renderAdjust({
        subscription: buildSubscriptionResponse({
          subscription: {
            cancelled: false,
            cancelAtEndDate: true,
            status: "active",
            items: [],
          } as any,
        }),
      });

      expect(component.showAdjustPrivilegedControls()).toBe(false);
      expect(adjustElement()).toBeNull();
    });

    it("hides the adjust block for a provider-managed organization", async () => {
      await renderAdjust({
        organization: buildOrganization({
          canEditSubscription: true,
          usePam: true,
          hasProvider: true,
        }),
      });

      expect(component.showAdjustPrivilegedControls()).toBe(false);
      expect(adjustElement()).toBeNull();
    });

    it("does not render the adjust block for a user who cannot edit the subscription", async () => {
      await renderAdjust({
        organization: buildOrganization({ canEditSubscription: false, usePam: true }),
      });

      expect(adjustElement()).toBeNull();
    });

    it("passes the organization id and options to the adjust block", async () => {
      await renderAdjust();

      const child = fixture.debugElement.query(
        (el) => el.componentInstance instanceof MockPrivilegedControlsAdjustSubscriptionComponent,
      ).componentInstance as MockPrivilegedControlsAdjustSubscriptionComponent;

      expect(child.organizationId()).toBe("org-123");
      expect(child.options()).toEqual(component.privilegedControlsOptions());
    });

    it("refreshes the subscription and preview when the adjust block reports a change", async () => {
      await renderAdjust();

      const subscriptionReload = jest.spyOn(component.organizationSubscriptionResource, "reload");
      const previewReload = jest.spyOn(component.subscriptionPreview, "reload");
      const child = fixture.debugElement.query(
        (el) => el.componentInstance instanceof MockPrivilegedControlsAdjustSubscriptionComponent,
      ).componentInstance as MockPrivilegedControlsAdjustSubscriptionComponent;

      child.adjusted.emit();

      expect(subscriptionReload).toHaveBeenCalled();
      expect(previewReload).toHaveBeenCalled();
    });

    it("removes the adjust block once the refreshed organization no longer uses Privileged Controls", async () => {
      await renderAdjust();
      expect(adjustElement()).not.toBeNull();

      dataService.organization$.mockReturnValue(
        of(buildOrganization({ canEditSubscription: true, usePam: false })),
      );
      const child = fixture.debugElement.query(
        (el) => el.componentInstance instanceof MockPrivilegedControlsAdjustSubscriptionComponent,
      ).componentInstance as MockPrivilegedControlsAdjustSubscriptionComponent;

      child.adjusted.emit();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component.showAdjustPrivilegedControls()).toBe(false);
      expect(adjustElement()).toBeNull();
    });
  });

  describe("privileged controls contact sales", () => {
    // Privileged Controls itself is on unless a test turns it off; the billing flag is what each test varies.
    const setPamBillingSupport = (enabled: boolean, pamEnabled = true) =>
      configService.getFeatureFlag$.mockImplementation(
        (flag) =>
          of(
            (flag === FeatureFlag.Pam && pamEnabled) ||
              (flag === FeatureFlag.PamBillingSupport && enabled),
          ) as any,
      );

    // With PAM billing support off the server leaves the plan's Privileged Controls features out.
    const enterpriseSubscription = (overrides: Partial<OrganizationSubscriptionResponse> = {}) => {
      const subscription = buildSubscriptionResponse(overrides);
      subscription.plan = {
        ...subscription.plan,
        productTier: ProductTierType.Enterprise,
        PrivilegedControls: undefined,
      } as any;
      return subscription;
    };

    const render = async (options?: {
      organization?: Organization;
      subscription?: OrganizationSubscriptionResponse;
    }) => {
      createComponent({
        organization:
          options?.organization ?? buildOrganization({ canEditSubscription: true, usePam: true }),
        subscription: options?.subscription ?? enterpriseSubscription(),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
    };

    const changeElement = () =>
      fixture.nativeElement.querySelector("#privileged-controls-contact-sales-to-change");
    const addElement = () =>
      fixture.nativeElement.querySelector("#privileged-controls-contact-sales-to-add");
    const seatsElement = () =>
      fixture.nativeElement.querySelector("#privileged-controls-read-only-seats");

    beforeEach(() => {
      i18nService.t.mockImplementation((key: string, p1?: string | number, p2?: string | number) =>
        key === "privilegedControlsSeatsInUse" ? `${p1} of ${p2} seats in use` : key,
      );
    });

    describe("organization with Privileged Controls", () => {
      it("shows seats in use out of total seats and a Contact sales link when PAM billing support is off", async () => {
        setPamBillingSupport(false);

        await render({
          subscription: enterpriseSubscription({
            pamSeats: 10,
            occupiedPamSeats: 7,
            maxAutoscalePamSeats: 9,
          }),
        });

        expect(component.showPrivilegedControlsContactSalesToChange()).toBe(true);
        expect(component.showAdjustPrivilegedControls()).toBe(false);
        expect(
          fixture.nativeElement.querySelector("app-privileged-controls-adjust-subscription"),
        ).toBeNull();
        expect(seatsElement().textContent.trim()).toBe("7 of 10 seats in use");
        expect(changeElement().textContent).not.toContain("9");
        const link = fixture.nativeElement.querySelector(
          "#organization-subscription-cloud_button_privileged-controls-contact-sales-change",
        );
        expect(link.getAttribute("href")).toBe(
          "https://bitwarden.com/contact-sales-privileged-controls/",
        );
        expect(link.getAttribute("target")).toBe("_blank");
        expect(changeElement().textContent).toContain("privilegedControlsChangeThroughSales");
      });

      it("shows the Contact sales link without counts when the subscription carries none", async () => {
        setPamBillingSupport(false);

        await render({
          subscription: enterpriseSubscription({
            pamSeats: undefined,
            occupiedPamSeats: undefined,
          }),
        });

        expect(changeElement()).not.toBeNull();
        expect(changeElement().querySelector("a")).not.toBeNull();
        expect(seatsElement()).toBeNull();
      });

      it("omits the seats line when the server sends no occupied seat count", async () => {
        setPamBillingSupport(false);

        await render({
          subscription: enterpriseSubscription({ pamSeats: 10, occupiedPamSeats: undefined }),
        });

        expect(changeElement()).not.toBeNull();
        expect(seatsElement()).toBeNull();
      });

      it("shows seats in use and the same Contact sales copy for a sales-initiated trial", async () => {
        setPamBillingSupport(false);

        await render({
          subscription: enterpriseSubscription({
            pamSeats: 12,
            occupiedPamSeats: 3,
            maxAutoscalePamSeats: 20,
            isOnPamSalesInitiatedTrial: true,
          }),
        });

        expect(changeElement()).not.toBeNull();
        expect(changeElement().querySelector("a")).not.toBeNull();
        expect(seatsElement().textContent.trim()).toBe("3 of 12 seats in use");
        expect(changeElement().textContent).toContain("privilegedControlsChangeThroughSales");
        expect(changeElement().textContent).not.toContain("20");
      });

      it("keeps the Contact sales link when the subscription is pending cancellation", async () => {
        setPamBillingSupport(false);

        await render({
          subscription: enterpriseSubscription({
            subscription: {
              cancelled: false,
              cancelAtEndDate: true,
              status: "active",
              items: [],
            } as any,
          }),
        });

        expect(component.showPrivilegedControlsContactSalesToChange()).toBe(true);
        expect(changeElement()).not.toBeNull();
      });

      it("keeps the Contact sales link when the subscription is cancelled", async () => {
        setPamBillingSupport(false);

        await render({
          subscription: enterpriseSubscription({
            subscription: { cancelled: true, items: [] } as any,
          }),
        });

        expect(component.showPrivilegedControlsContactSalesToChange()).toBe(true);
        expect(changeElement()).not.toBeNull();
      });

      it("shows the Contact sales link for a non-Enterprise organization that has Privileged Controls", async () => {
        // Pins current behaviour: the read-only block keys off the organization having Privileged Controls,
        // not its plan tier.
        setPamBillingSupport(false);

        await render({ subscription: buildSubscriptionResponse() });

        expect(component.showPrivilegedControlsContactSalesToChange()).toBe(true);
        expect(changeElement()).not.toBeNull();
        expect(addElement()).toBeNull();
      });

      it("shows no Contact sales link while the Privileged Controls flag itself is off", async () => {
        setPamBillingSupport(false, false);

        await render();

        expect(component.showPrivilegedControlsContactSalesToChange()).toBe(false);
        expect(changeElement()).toBeNull();
      });

      it("does not offer to add Privileged Controls", async () => {
        setPamBillingSupport(false);

        await render();

        expect(component.showPrivilegedControlsContactSalesToAdd()).toBe(false);
        expect(addElement()).toBeNull();
      });

      it("shows no Contact sales link for a provider-managed organization", async () => {
        setPamBillingSupport(false);

        await render({
          organization: buildOrganization({
            canEditSubscription: true,
            usePam: true,
            hasProvider: true,
          }),
        });

        expect(changeElement()).toBeNull();
      });

      it("shows the adjust form and no Contact sales link when PAM billing support is on", async () => {
        setPamBillingSupport(true);

        await render({ subscription: buildSubscriptionResponse() });

        expect(component.showPrivilegedControlsContactSalesToChange()).toBe(false);
        expect(changeElement()).toBeNull();
        expect(
          fixture.nativeElement.querySelector("app-privileged-controls-adjust-subscription"),
        ).not.toBeNull();
      });
    });

    describe("Enterprise organization without Privileged Controls", () => {
      const withoutPrivilegedControls = (overrides: Partial<Organization> = {}) =>
        buildOrganization({ canEditSubscription: true, usePam: false, ...overrides });

      it("shows a Contact sales call to action when PAM billing support is off", async () => {
        setPamBillingSupport(false);

        await render({ organization: withoutPrivilegedControls() });

        expect(component.showPrivilegedControlsContactSalesToAdd()).toBe(true);
        const link = fixture.nativeElement.querySelector(
          "#organization-subscription-cloud_button_privileged-controls-contact-sales-add",
        );
        expect(link.getAttribute("href")).toBe(
          "https://bitwarden.com/contact-sales-privileged-controls/",
        );
        expect(link.getAttribute("target")).toBe("_blank");
        expect(addElement().textContent).toContain("privilegedControlsAddThroughSales");
        expect(changeElement()).toBeNull();
      });

      it("shows no call to action while the Privileged Controls flag itself is off", async () => {
        setPamBillingSupport(false, false);

        await render({ organization: withoutPrivilegedControls() });

        expect(component.showPrivilegedControlsContactSalesToAdd()).toBe(false);
        expect(addElement()).toBeNull();
      });

      it("shows no call to action when PAM billing support is on", async () => {
        setPamBillingSupport(true);

        await render({ organization: withoutPrivilegedControls() });

        expect(component.showPrivilegedControlsContactSalesToAdd()).toBe(false);
        expect(addElement()).toBeNull();
      });

      it("shows no call to action on a non-Enterprise plan", async () => {
        setPamBillingSupport(false);

        await render({
          organization: withoutPrivilegedControls(),
          subscription: buildSubscriptionResponse(),
        });

        expect(addElement()).toBeNull();
      });

      it("shows no call to action for a provider-managed organization", async () => {
        setPamBillingSupport(false);

        await render({ organization: withoutPrivilegedControls({ hasProvider: true }) });

        expect(addElement()).toBeNull();
      });

      it("shows no call to action during a sales-initiated Privileged Controls trial", async () => {
        setPamBillingSupport(false);

        await render({
          organization: withoutPrivilegedControls(),
          subscription: enterpriseSubscription({ isOnPamSalesInitiatedTrial: true }),
        });

        expect(addElement()).toBeNull();
      });

      it("shows no call to action when the subscription is pending cancellation", async () => {
        setPamBillingSupport(false);

        await render({
          organization: withoutPrivilegedControls(),
          subscription: enterpriseSubscription({
            subscription: {
              cancelled: false,
              cancelAtEndDate: true,
              status: "active",
              items: [],
            } as any,
          }),
        });

        expect(addElement()).toBeNull();
      });

      it("does not render for a user who cannot edit the subscription", async () => {
        setPamBillingSupport(false);

        await render({ organization: withoutPrivilegedControls({ canEditSubscription: false }) });

        expect(addElement()).toBeNull();
      });
    });
  });

  describe("privileged controls options", () => {
    it("maps the Privileged Controls seat options from the subscription", async () => {
      createComponent({
        subscription: buildSubscriptionResponse({ maxAutoscalePamSeats: 25 }),
        detectChanges: true,
      });
      await fixture.whenStable();

      expect(component.privilegedControlsOptions()).toEqual({
        seatCount: 15,
        maxAutoscaleSeats: 25,
        passwordManagerSeats: 10,
        passwordManagerMaxAutoscaleSeats: 20,
        seatPrice: 5,
        interval: "year",
      });
    });

    it("passes no Password Manager limit when the organization has none", async () => {
      createComponent({
        subscription: buildSubscriptionResponse({ maxAutoscaleSeats: null as unknown as number }),
        detectChanges: true,
      });
      await fixture.whenStable();

      expect(
        component.privilegedControlsOptions()?.passwordManagerMaxAutoscaleSeats,
      ).toBeUndefined();
    });

    it("uses a monthly interval for a monthly plan", async () => {
      const subscription = buildSubscriptionResponse();
      subscription.plan = { ...subscription.plan, isAnnual: false } as any;
      createComponent({ subscription, detectChanges: true });
      await fixture.whenStable();

      expect(component.privilegedControlsOptions()?.interval).toBe("month");
    });

    it("returns null when the organization has no Privileged Controls seats", async () => {
      createComponent({
        subscription: buildSubscriptionResponse({ pamSeats: undefined }),
        detectChanges: true,
      });
      await fixture.whenStable();

      expect(component.privilegedControlsOptions()).toBeNull();
    });
  });

  describe("free organization", () => {
    it("shows the free-plan details table instead of the preview card", async () => {
      // A free org has no Stripe subscription, so the preview is never the source of truth.
      dataService.getSubscriptionPreview.mockRejectedValue(new Error("no subscription"));

      createComponent({
        organization: buildOrganization({
          isFreeOrg: true,
          canEditSubscription: true,
          usePasswordManager: true,
          useSecretsManager: true,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      const rows = fixture.nativeElement.querySelectorAll("tr");
      expect(rows).toHaveLength(2);
      expect(fixture.nativeElement.textContent).toContain("passwordManager");
      expect(fixture.nativeElement.textContent).toContain("secretsManager");
      expect(fixture.nativeElement.textContent).toContain("freeOrganization");
      expect(fixture.nativeElement.querySelector("billing-subscription-card")).toBeNull();
      expect(fixture.nativeElement.textContent).not.toContain("subscriptionDetailsNotLoading");
    });

    it("shows storage usage but no add/remove buttons for a free organization", async () => {
      // Matches the legacy page: free orgs see the usage bar, but have no subscription to modify.
      createComponent({
        organization: buildOrganization({ isFreeOrg: true, canEditSubscription: true }),
        subscription: buildSubscriptionResponse({ subscription: null, planType: PlanType.Free }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent ?? "";
      expect(text).toContain("storage");
      expect(text).not.toContain("addStorage");
      expect(text).not.toContain("removeStorage");
      // No subscription to cancel, so the cancellation button is hidden.
      expect(text).not.toContain("cancelSubscription");
      // Free orgs still get the upgrade path and the management sections.
      expect(text).toContain("changeBillingPlan");
      expect(text).toContain("manageSubscription");
      expect(text).toContain("subscriptionFreePlan");
      expect(text).toContain("additionalOptions");
      expect(text).toContain("additionalOptionsDesc");
    });
  });

  describe("resubscribe", () => {
    const createLoaded = async (status: string) => {
      createComponent({
        subscription: buildSubscriptionResponse({ subscription: { status } as any }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it.each(["canceled", "incomplete_expired"])(
      "opens the restart dialog for a %s subscription",
      async (status) => {
        await createLoaded(status);
        const changePlan = jest.spyOn(component, "changePlan").mockResolvedValue();
        const reload = jest.spyOn(component.organizationSubscriptionResource, "reload");

        await component.resubscribe();

        expect(openRestartDialog).toHaveBeenCalledWith(TestBed.inject(DialogService), {
          data: {
            organizationId: "org-123",
            subscription: component.organizationSubscription(),
          },
        });
        expect(changePlan).not.toHaveBeenCalled();
        expect(reload).toHaveBeenCalled();
      },
    );

    it("does not refresh when the restart dialog is closed without submitting", async () => {
      openRestartDialog.mockReturnValue({
        closed: of(RestartSubscriptionDialogResultType.Closed),
      } as ReturnType<typeof restartSubscriptionDialog.openRestartSubscriptionDialog>);
      await createLoaded("canceled");
      const reload = jest.spyOn(component.organizationSubscriptionResource, "reload");

      await component.resubscribe();

      expect(openRestartDialog).toHaveBeenCalled();
      expect(reload).not.toHaveBeenCalled();
    });

    it("opens change plan for an active subscription", async () => {
      await createLoaded("active");
      const changePlan = jest.spyOn(component, "changePlan").mockResolvedValue();

      await component.resubscribe(ProductTierType.Enterprise);

      expect(openRestartDialog).not.toHaveBeenCalled();
      expect(changePlan).toHaveBeenCalledWith(ProductTierType.Enterprise);
    });
  });

  describe("reinstate", () => {
    let dialogService: jest.Mocked<DialogService>;
    let organizationApiService: jest.Mocked<OrganizationApiServiceAbstraction>;
    let toastService: jest.Mocked<ToastService>;
    let validationService: jest.Mocked<ValidationService>;

    beforeEach(async () => {
      dialogService = TestBed.inject(DialogService) as jest.Mocked<DialogService>;
      organizationApiService = TestBed.inject(
        OrganizationApiServiceAbstraction,
      ) as jest.Mocked<OrganizationApiServiceAbstraction>;
      toastService = TestBed.inject(ToastService) as jest.Mocked<ToastService>;
      validationService = TestBed.inject(ValidationService) as jest.Mocked<ValidationService>;
      dialogService.openSimpleDialog.mockResolvedValue(true);

      createComponent({ detectChanges: true });
      await fixture.whenStable();
      fixture.detectChanges();
    });

    it("shows the success toast when the server reinstates the subscription", async () => {
      organizationApiService.reinstate.mockResolvedValue(undefined);

      await component.reinstate();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "subscriptionIsNowActive" }),
      );
    });

    it("shows the server's error when the server refuses to reinstate", async () => {
      const error = new Error("refused");
      organizationApiService.reinstate.mockRejectedValue(error);

      await component.reinstate();

      expect(validationService.showError).toHaveBeenCalledWith(error);
    });

    it("does not show the success toast when the server refuses to reinstate", async () => {
      organizationApiService.reinstate.mockRejectedValue(new Error("refused"));

      await component.reinstate();

      expect(toastService.showToast).not.toHaveBeenCalled();
    });
  });

  describe("removeSponsorship", () => {
    let dialogService: jest.Mocked<DialogService>;
    let apiService: jest.Mocked<ApiService>;
    let toastService: jest.Mocked<ToastService>;
    let validationService: jest.Mocked<ValidationService>;

    const removeSponsorshipButton = (): HTMLButtonElement =>
      fixture.debugElement
        .queryAll(By.css("button"))
        .map((button) => button.nativeElement as HTMLButtonElement)
        .find((button) => button.textContent?.trim() === "removeSponsorship")!;

    beforeEach(async () => {
      dialogService = TestBed.inject(DialogService) as jest.Mocked<DialogService>;
      apiService = TestBed.inject(ApiService) as jest.Mocked<ApiService>;
      toastService = TestBed.inject(ToastService) as jest.Mocked<ToastService>;
      validationService = TestBed.inject(ValidationService) as jest.Mocked<ValidationService>;
      dialogService.openSimpleDialog.mockResolvedValue(true);

      createComponent({
        organization: buildOrganization({ canEditSubscription: true }),
        subscription: buildSubscriptionResponse({
          subscription: { items: [{ sponsoredSubscriptionItem: true }], cancelled: false } as any,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();
    });

    it("shows the success toast when the server removes the sponsorship", async () => {
      apiService.deleteRemoveSponsorship.mockResolvedValue(undefined);

      await component.removeSponsorship();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "removeSponsorshipSuccess" }),
      );
    });

    it("rejects with the server's error when the server refuses to remove the sponsorship", async () => {
      const error = new Error("refused");
      apiService.deleteRemoveSponsorship.mockRejectedValue(error);

      await expect(component.removeSponsorship()).rejects.toBe(error);
    });

    it("does not show the success toast when the server refuses to remove the sponsorship", async () => {
      apiService.deleteRemoveSponsorship.mockRejectedValue(new Error("refused"));

      await expect(component.removeSponsorship()).rejects.toThrow();

      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("shows the server's error when the Remove sponsorship button's request is refused", async () => {
      const error = new Error("refused");
      apiService.deleteRemoveSponsorship.mockRejectedValue(error);

      removeSponsorshipButton().click();
      await fixture.whenStable();

      expect(validationService.showError).toHaveBeenCalledWith(error);
    });
  });

  describe("upgrade deep link", () => {
    it("does not auto-open the upgrade flow without the upgrade query param", async () => {
      createComponent();
      const resubscribe = jest.spyOn(component, "resubscribe").mockResolvedValue();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(resubscribe).not.toHaveBeenCalled();
    });

    it("auto-opens the upgrade flow once the subscription loads when ?upgrade is present", async () => {
      const queryParamMap = new BehaviorSubject(convertToParamMap({}));
      activatedRoute.queryParamMap = queryParamMap;

      createComponent({ detectChanges: true });
      const resubscribe = jest.spyOn(component, "resubscribe").mockResolvedValue();
      queryParamMap.next(convertToParamMap({ upgrade: "true" }));
      await fixture.whenStable();
      fixture.detectChanges();

      expect(resubscribe).toHaveBeenCalledWith(undefined);
    });

    it("passes the deep-link productTierType to resubscribe", async () => {
      const queryParamMap = new BehaviorSubject(convertToParamMap({}));
      activatedRoute.queryParamMap = queryParamMap;

      createComponent({ detectChanges: true });
      const resubscribe = jest.spyOn(component, "resubscribe").mockResolvedValue();
      queryParamMap.next(
        convertToParamMap({
          upgrade: "true",
          productTierType: ProductTierType.Enterprise.toString(),
        }),
      );
      await fixture.whenStable();
      fixture.detectChanges();

      expect(resubscribe).toHaveBeenCalledWith(ProductTierType.Enterprise);
    });

    it("ignores an invalid productTierType and falls back to the current tier", async () => {
      const queryParamMap = new BehaviorSubject(convertToParamMap({}));
      activatedRoute.queryParamMap = queryParamMap;

      createComponent({ detectChanges: true });
      const resubscribe = jest.spyOn(component, "resubscribe").mockResolvedValue();
      queryParamMap.next(
        convertToParamMap({
          upgrade: "true",
          productTierType: "not-a-tier",
        }),
      );
      await fixture.whenStable();
      fixture.detectChanges();

      expect(resubscribe).toHaveBeenCalledWith(undefined);
    });

    it("treats an empty productTierType as absent and falls back to the current tier", async () => {
      const queryParamMap = new BehaviorSubject(convertToParamMap({}));
      activatedRoute.queryParamMap = queryParamMap;

      createComponent({ detectChanges: true });
      const resubscribe = jest.spyOn(component, "resubscribe").mockResolvedValue();
      queryParamMap.next(
        convertToParamMap({
          upgrade: "true",
          productTierType: "",
        }),
      );
      await fixture.whenStable();
      fixture.detectChanges();

      expect(resubscribe).toHaveBeenCalledWith(undefined);
    });

    it("opens the restart dialog for ?upgrade when the subscription has ended", async () => {
      const queryParamMap = new BehaviorSubject(convertToParamMap({}));
      activatedRoute.queryParamMap = queryParamMap;

      createComponent({
        subscription: buildSubscriptionResponse({ subscription: { status: "canceled" } as any }),
        detectChanges: true,
      });
      const changePlan = jest.spyOn(component, "changePlan").mockResolvedValue();
      queryParamMap.next(convertToParamMap({ upgrade: "true" }));
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(openRestartDialog).toHaveBeenCalled();
      expect(changePlan).not.toHaveBeenCalled();
    });
  });

  describe("provider-managed messaging", () => {
    it("shows the provider-managed billing message for a non-provider user", async () => {
      createComponent({
        organization: buildOrganization({
          canViewSubscription: false,
          hasProvider: true,
          hasBillableProvider: true,
          isProviderUser: false,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain("billingManagedByProvider");
      expect(fixture.nativeElement.textContent).toContain("billingContactProviderForAssistance");
    });

    it("shows the provider portal link for a provider user", async () => {
      createComponent({
        organization: buildOrganization({
          canViewSubscription: false,
          hasProvider: true,
          hasBillableProvider: true,
          isProviderUser: true,
        }),
        detectChanges: true,
      });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain("manageSubscriptionFromThe");
      expect(fixture.nativeElement.textContent).toContain("providerPortal");
    });
  });
  describe("FedRAMP (gov mode)", () => {
    const buildResoldOwner = () =>
      buildOrganization({
        canViewSubscription: false,
        hasProvider: true,
        hasReseller: true,
        isOwner: true,
        selfHost: true,
        productTierType: ProductTierType.Enterprise,
      });

    const renderedText = async (): Promise<string> => {
      await fixture.whenStable();
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).textContent ?? "";
    };

    it("shows the seats line for a resold organization without a subscription", async () => {
      createComponent({
        organization: buildResoldOwner(),
        subscription: null,
        resoldOrganizationSeatsRemaining: 9,
        govMode: true,
        detectChanges: true,
      });

      const text = await renderedText();
      expect(text).toContain("seatsRemaining");
      expect(text).not.toContain("billingPlan");
    });

    it("hides the self-hosting section for a resold organization", async () => {
      createComponent({
        organization: buildResoldOwner(),
        subscription: null,
        resoldOrganizationSeatsRemaining: 9,
        govMode: true,
        detectChanges: true,
      });

      const text = await renderedText();
      expect(text).not.toContain("selfHostingTitleProper");
      expect(text).not.toContain("downloadLicense");
      expect(text).not.toContain("setUpBillingSync");
    });

    it("hides the self-hosting section for a self-serve organization", async () => {
      createComponent({
        organization: buildOrganization({
          selfHost: true,
          canEditSubscription: true,
          productTierType: ProductTierType.Enterprise,
        }),
        govMode: true,
        detectChanges: true,
      });

      const text = await renderedText();
      expect(text).not.toContain("selfHostingTitleProper");
      expect(text).not.toContain("downloadLicense");
    });

    it("shows the self-hosting section for a self-serve organization outside gov mode", async () => {
      createComponent({
        organization: buildOrganization({
          selfHost: true,
          canEditSubscription: true,
          productTierType: ProductTierType.Enterprise,
        }),
        govMode: false,
        detectChanges: true,
      });

      const text = await renderedText();
      expect(text).toContain("selfHostingTitleProper");
      expect(text).toContain("downloadLicense");
    });

    it("shows no seats line for a resold organization without a subscription outside gov mode", async () => {
      createComponent({
        organization: buildResoldOwner(),
        subscription: null,
        resoldOrganizationSeatsRemaining: 9,
        govMode: false,
        detectChanges: true,
      });

      const text = await renderedText();
      expect(text).not.toContain("seatsRemaining");
    });

    it("still shows the self-hosting section outside gov mode", async () => {
      createComponent({
        organization: buildResoldOwner(),
        resoldOrganizationSeatsRemaining: 9,
        govMode: false,
        detectChanges: true,
      });

      const text = await renderedText();
      expect(text).toContain("seatsRemaining");
      expect(text).toContain("selfHostingTitleProper");
      expect(text).toContain("downloadLicense");
      expect(text).toContain("setUpBillingSync");
    });

    it("shows only the headings when the seat count is unavailable in gov mode", async () => {
      createComponent({
        organization: buildResoldOwner(),
        subscription: null,
        resoldOrganizationSeatsRemaining: null,
        govMode: true,
        detectChanges: true,
      });

      const text = await renderedText();
      expect(text).toContain("manageSubscription");
      expect(text).not.toContain("seatsRemaining");
    });
  });
});
