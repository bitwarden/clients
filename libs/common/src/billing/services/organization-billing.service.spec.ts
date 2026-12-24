import { mock } from "jest-mock-extended";

import { newGuid } from "@bitwarden/guid";
import { UserId } from "@bitwarden/user-core";

import { ApiService } from "../../abstractions/api.service";
import { OrganizationApiServiceAbstraction as OrganizationApiService } from "../../admin-console/abstractions/organization/organization-api.service.abstraction";
import { OrganizationKeysRequest } from "../../admin-console/models/request/organization-keys.request";
import { OrganizationResponse } from "../../admin-console/models/response/organization.response";
import {
  NewOrganizationKeys,
  OrganizationKeysService,
} from "../../key-management/keys/services/abstractions/organization-keys.service";
import { I18nService } from "../../platform/abstractions/i18n.service";
import { SyncService } from "../../platform/sync";
import {
  BillingApiServiceAbstraction,
  PaymentInformation,
  SubscriptionInformation,
} from "../abstractions";
import { InitiationPath, PaymentMethodType, PlanType } from "../enums";

import { OrganizationBillingService } from "./organization-billing.service";

describe("OrganizationBillingService", () => {
  let apiService: jest.Mocked<ApiService>;
  let billingApiService: jest.Mocked<BillingApiServiceAbstraction>;
  let organizationKeysService: jest.Mocked<OrganizationKeysService>;
  let i18nService: jest.Mocked<I18nService>;
  let organizationApiService: jest.Mocked<OrganizationApiService>;
  let syncService: jest.Mocked<SyncService>;

  let sut: OrganizationBillingService;

  const mockUserId = newGuid() as UserId;
  const mockKeys: NewOrganizationKeys = {
    encryptedOrganizationKey: "encrypted-key",
    publicKey: "key",
    encryptedPrivateKey: "encrypted-private-key",
    encryptedCollectionName: "collection-encrypted",
  };

  beforeEach(() => {
    apiService = mock<ApiService>();
    billingApiService = mock<BillingApiServiceAbstraction>();
    organizationKeysService = mock<OrganizationKeysService>();
    i18nService = mock<I18nService>();
    organizationApiService = mock<OrganizationApiService>();
    syncService = mock<SyncService>();

    sut = new OrganizationBillingService(
      apiService,
      billingApiService,
      organizationKeysService,
      i18nService,
      organizationApiService,
      syncService,
    );
  });

  afterEach(() => {
    return jest.resetAllMocks();
  });

  describe("purchaseSubscription()", () => {
    it("given valid subscription information, then it returns successful response", async () => {
      //Arrange
      const subscriptionInformation = {
        organization: { name: "test-business", billingEmail: "test@test.com" },
        plan: { type: PlanType.EnterpriseAnnually2023 },
        payment: {
          paymentMethod: ["card-token", PaymentMethodType.Card],
          billing: { postalCode: "12345" },
        },
      } as SubscriptionInformation;

      const organizationResponse = {
        name: subscriptionInformation.organization.name,
        billingEmail: subscriptionInformation.organization.billingEmail,
        planType: subscriptionInformation.plan!.type,
      } as OrganizationResponse;

      organizationApiService.create.mockResolvedValue(organizationResponse);
      organizationKeysService.makeOrganizationKeys.mockResolvedValue(mockKeys);

      //Act
      const response = await sut.purchaseSubscription(subscriptionInformation, mockUserId);

      //Assert
      expect(organizationApiService.create).toHaveBeenCalledTimes(1);
      expect(response).toEqual(organizationResponse);
    });

    it("given organization creation fails, then it throws an error", async () => {
      // Arrange
      const subscriptionInformation = {
        organization: { name: "test-business", billingEmail: "test@test.com" },
        plan: { type: PlanType.EnterpriseAnnually2023 },
        payment: {
          paymentMethod: ["card-token", PaymentMethodType.Card],
          billing: { postalCode: "12345" },
        },
      } as SubscriptionInformation;

      organizationApiService.create.mockRejectedValue(new Error("Failed to create organization"));
      organizationKeysService.makeOrganizationKeys.mockResolvedValue(mockKeys);

      // Act & Assert
      await expect(sut.purchaseSubscription(subscriptionInformation, mockUserId)).rejects.toThrow(
        "Failed to create organization",
      );
    });

    it("given key generation fails, then it throws an error", async () => {
      // Arrange
      const subscriptionInformation = {
        organization: { name: "test-business", billingEmail: "test@test.com" },
        plan: { type: PlanType.EnterpriseAnnually2023 },
        payment: {
          paymentMethod: ["card-token", PaymentMethodType.Card],
          billing: { postalCode: "12345" },
        },
      } as SubscriptionInformation;

      organizationKeysService.makeOrganizationKeys.mockRejectedValue(
        new Error("Key generation failed"),
      );

      // Act & Assert
      await expect(sut.purchaseSubscription(subscriptionInformation, mockUserId)).rejects.toThrow(
        "Key generation failed",
      );
    });

    it("given an invalid plan type, then it throws an error", async () => {
      // Arrange
      const subscriptionInformation = {
        organization: { name: "test-business", billingEmail: "test@test.com" },
        plan: { type: -1 as unknown as PlanType },
        payment: {
          paymentMethod: ["card-token", PaymentMethodType.Card],
          billing: { postalCode: "12345" },
        },
      } as SubscriptionInformation;

      // Act & Assert
      await expect(sut.purchaseSubscription(subscriptionInformation, mockUserId)).rejects.toThrow();
    });
  });

  describe("purchaseSubscriptionNoPaymentMethod()", () => {
    it("given valid subscription information, then it returns successful response", async () => {
      //Arrange
      const subscriptionInformation = {
        organization: { name: "test-business", billingEmail: "test@test.com" },
        plan: { type: PlanType.EnterpriseAnnually2023 },
      } as SubscriptionInformation;

      const organizationResponse = {
        name: subscriptionInformation.organization.name,
        plan: { type: subscriptionInformation.plan!.type },
        planType: subscriptionInformation.plan!.type,
      } as OrganizationResponse;

      organizationApiService.createWithoutPayment.mockResolvedValue(organizationResponse);
      organizationKeysService.makeOrganizationKeys.mockResolvedValue(mockKeys);

      //Act
      const response = await sut.purchaseSubscriptionNoPaymentMethod(
        subscriptionInformation,
        mockUserId,
      );

      //Assert
      expect(organizationApiService.createWithoutPayment).toHaveBeenCalledTimes(1);
      expect(response).toEqual(organizationResponse);
    });

    it("given organization creation fails without payment method, then it throws an error", async () => {
      const subscriptionInformation = {
        organization: { name: "test-business", billingEmail: "test@test.com" },
        plan: { type: PlanType.EnterpriseAnnually2023 },
      } as SubscriptionInformation;

      organizationApiService.createWithoutPayment.mockRejectedValue(new Error("Creation failed"));
      organizationKeysService.makeOrganizationKeys.mockResolvedValue(mockKeys);

      await expect(
        sut.purchaseSubscriptionNoPaymentMethod(subscriptionInformation, mockUserId),
      ).rejects.toThrow("Creation failed");
    });

    it("given key generation fails, then it throws an error", async () => {
      const subscriptionInformation = {
        organization: { name: "test-business", billingEmail: "test@test.com" },
        plan: { type: PlanType.EnterpriseAnnually2023 },
      } as SubscriptionInformation;

      organizationKeysService.makeOrganizationKeys.mockRejectedValue(
        new Error("Key generation failed"),
      );

      await expect(
        sut.purchaseSubscriptionNoPaymentMethod(subscriptionInformation, mockUserId),
      ).rejects.toThrow("Key generation failed");
    });
  });

  describe("startFree()", () => {
    it("given valid free plan information, then it creates a free organization", async () => {
      const subscriptionInformation = {
        organization: { name: "test-business", billingEmail: "test@test.com" },
        plan: { type: PlanType.Free },
      } as SubscriptionInformation;

      const organizationResponse = {
        name: subscriptionInformation.organization.name,
        billingEmail: subscriptionInformation.organization.billingEmail,
        planType: subscriptionInformation.plan!.type,
      } as OrganizationResponse;

      organizationApiService.create.mockResolvedValue(organizationResponse);
      organizationKeysService.makeOrganizationKeys.mockResolvedValue(mockKeys);

      //Act
      const response = await sut.startFree(subscriptionInformation, mockUserId);

      //Assert
      expect(organizationApiService.create).toHaveBeenCalledTimes(1);
      expect(response).toEqual(organizationResponse);
    });

    it("given key generation fails, then it throws an error", async () => {
      const subscriptionInformation = {
        organization: { name: "test-business", billingEmail: "test@test.com" },
        plan: { type: PlanType.Free },
      } as SubscriptionInformation;

      organizationKeysService.makeOrganizationKeys.mockRejectedValue(
        new Error("Key generation failed"),
      );

      await expect(sut.startFree(subscriptionInformation, mockUserId)).rejects.toThrow(
        "Key generation failed",
      );
    });

    it("given organization creation fails, then it throws an error", async () => {
      // Arrange
      const subscriptionInformation = {
        organization: { name: "test-business", billingEmail: "test@test.com" },
        plan: { type: PlanType.Free },
      } as SubscriptionInformation;

      organizationApiService.create.mockRejectedValue(new Error("Failed to create organization"));
      organizationKeysService.makeOrganizationKeys.mockResolvedValue(mockKeys);
      // Act & Assert
      await expect(sut.startFree(subscriptionInformation, mockUserId)).rejects.toThrow(
        "Failed to create organization",
      );
    });
  });

  describe("organization key creation methods", () => {
    const organizationKeys: NewOrganizationKeys = {
      encryptedOrganizationKey: "encryptedOrgKey",
      publicKey: "public-key",
      encryptedPrivateKey: "encryptedPrivateKey",
      encryptedCollectionName: "encryptedCollectionName",
    };
    const mockSubscription = {
      organization: {
        name: "Test Org",
        businessName: "Test Business",
        billingEmail: "test@example.com",
        initiationPath: InitiationPath.RegistrationForm,
      },
      plan: {
        type: 0, // Free plan
        passwordManagerSeats: 0,
        subscribeToSecretsManager: false,
        isFromSecretsManagerTrial: false,
      },
    } as SubscriptionInformation;
    const mockResponse = { id: "org-id" } as OrganizationResponse;

    const expectedRequestObject = {
      name: "Test Org",
      businessName: "Test Business",
      billingEmail: "test@example.com",
      initiationPath: InitiationPath.RegistrationForm,
      planType: 0,
      key: organizationKeys.encryptedOrganizationKey,
      keys: new OrganizationKeysRequest(
        organizationKeys.publicKey,
        organizationKeys.encryptedPrivateKey,
      ),
      collectionName: organizationKeys.encryptedCollectionName,
    };

    beforeEach(() => {
      organizationKeysService.makeOrganizationKeys.mockResolvedValue(organizationKeys);
      i18nService.t.mockReturnValue("Default Collection");

      organizationApiService.create.mockResolvedValue(mockResponse);
    });

    describe("purchaseSubscription", () => {
      it("maps Privileged Controls fields onto the create request", async () => {
        const subscription = {
          ...mockSubscription,
          plan: {
            type: PlanType.EnterpriseAnnually,
            passwordManagerSeats: 1,
            subscribeToPrivilegedControls: true,
            pamSeats: 6,
          },
          payment: {
            paymentMethod: ["test-token", PaymentMethodType.Card],
            billing: { postalCode: "12345", country: "US" },
          },
        } as SubscriptionInformation;

        await sut.purchaseSubscription(subscription, mockUserId);

        expect(organizationApiService.create).toHaveBeenCalledWith(
          expect.objectContaining({ usePrivilegedControls: true, pamSeats: 6 }),
        );
      });

      it("sets the correct organization keys on the organization creation request", async () => {
        const subscriptionWithPayment = {
          ...mockSubscription,
          payment: {
            paymentMethod: ["test-token", PaymentMethodType.Card],
            billing: {
              postalCode: "12345",
              country: "US",
            },
          } as PaymentInformation,
        } as SubscriptionInformation;
        const result = await sut.purchaseSubscription(subscriptionWithPayment, mockUserId);

        expect(organizationKeysService.makeOrganizationKeys).toHaveBeenCalledWith(
          mockUserId,
          "Default Collection",
        );
        expect(organizationApiService.create).toHaveBeenCalledWith(
          expect.objectContaining(expectedRequestObject),
        );
        expect(apiService.refreshIdentityToken).toHaveBeenCalled();
        expect(syncService.fullSync).toHaveBeenCalledWith(true);
        expect(result).toBe(mockResponse);
      });

      it("includes coupons in the request when coupons are provided", async () => {
        const subscriptionWithCoupons = {
          ...mockSubscription,
          payment: {
            paymentMethod: ["test-token", PaymentMethodType.Card],
            billing: { postalCode: "12345", country: "US" },
          } as PaymentInformation,
          coupons: ["coupon-abc", "coupon-xyz"],
        } as SubscriptionInformation;

        await sut.purchaseSubscription(subscriptionWithCoupons, mockUserId);

        expect(organizationApiService.create).toHaveBeenCalledWith(
          expect.objectContaining({ coupons: ["coupon-abc", "coupon-xyz"] }),
        );
      });

      it("does not include coupons in the request when coupons are not provided", async () => {
        const subscriptionWithoutCoupons = {
          ...mockSubscription,
          payment: {
            paymentMethod: ["test-token", PaymentMethodType.Card],
            billing: { postalCode: "12345", country: "US" },
          } as PaymentInformation,
        } as SubscriptionInformation;

        await sut.purchaseSubscription(subscriptionWithoutCoupons, mockUserId);

        expect(organizationApiService.create).toHaveBeenCalledWith(
          expect.not.objectContaining({ coupons: expect.anything() }),
        );
      });

      it("does not include coupons in the request when an empty coupons array is provided", async () => {
        const subscriptionWithEmptyCoupons = {
          ...mockSubscription,
          payment: {
            paymentMethod: ["test-token", PaymentMethodType.Card],
            billing: { postalCode: "12345", country: "US" },
          } as PaymentInformation,
          coupons: [],
        } as SubscriptionInformation;

        await sut.purchaseSubscription(subscriptionWithEmptyCoupons, mockUserId);

        expect(organizationApiService.create).toHaveBeenCalledWith(
          expect.not.objectContaining({ coupons: expect.anything() }),
        );
      });

      it("names the default collection using the shared-folder terminology", async () => {
        const subscriptionWithPayment = {
          ...mockSubscription,
          payment: {
            paymentMethod: ["test-token", PaymentMethodType.Card],
            billing: { postalCode: "12345", country: "US" },
          } as PaymentInformation,
        } as SubscriptionInformation;

        await sut.purchaseSubscription(subscriptionWithPayment, mockUserId);

        expect(i18nService.t).toHaveBeenCalledWith("defaultSharedFolder");
      });
    });

    describe("purchaseSubscriptionNoPaymentMethod", () => {
      it("sets the correct organization keys on the organization creation request", async () => {
        organizationApiService.createWithoutPayment.mockResolvedValue(mockResponse);

        const result = await sut.purchaseSubscriptionNoPaymentMethod(mockSubscription, mockUserId);

        expect(organizationKeysService.makeOrganizationKeys).toHaveBeenCalledWith(
          mockUserId,
          "Default Collection",
        );
        expect(organizationApiService.createWithoutPayment).toHaveBeenCalledWith(
          expect.objectContaining(expectedRequestObject),
        );
        expect(apiService.refreshIdentityToken).toHaveBeenCalled();
        expect(syncService.fullSync).toHaveBeenCalledWith(true);
        expect(result).toBe(mockResponse);
      });
    });

    describe("startFree", () => {
      it("sets the correct organization keys on the organization creation request", async () => {
        const result = await sut.startFree(mockSubscription, mockUserId);

        expect(organizationKeysService.makeOrganizationKeys).toHaveBeenCalledWith(
          mockUserId,
          "Default Collection",
        );
        expect(organizationApiService.create).toHaveBeenCalledWith(
          expect.objectContaining(expectedRequestObject),
        );
        expect(apiService.refreshIdentityToken).toHaveBeenCalled();
        expect(syncService.fullSync).toHaveBeenCalledWith(true);
        expect(result).toBe(mockResponse);
      });
    });

    describe("restartSubscription", () => {
      it("sets the correct organization keys on the organization creation request", async () => {
        const subscriptionWithPayment = {
          ...mockSubscription,
          payment: {
            paymentMethod: ["test-token", PaymentMethodType.Card],
            billing: {
              postalCode: "12345",
              country: "US",
            },
          } as PaymentInformation,
        } as SubscriptionInformation;

        await sut.restartSubscription("org-id", subscriptionWithPayment, mockUserId);

        expect(organizationKeysService.makeOrganizationKeys).toHaveBeenCalledWith(
          mockUserId,
          "Default Collection",
        );
        expect(billingApiService.restartSubscription).toHaveBeenCalledWith(
          "org-id",
          expect.objectContaining(expectedRequestObject),
        );
      });
    });
  });
});
