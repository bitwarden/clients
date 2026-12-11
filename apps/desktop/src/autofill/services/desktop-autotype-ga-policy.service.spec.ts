import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, Observable, take } from "rxjs";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { AutotypeFeatureFlagState } from "@bitwarden/common/desktop-native/enums/autotype-feature-flag-state.enum";
import { autotypeFeatureFlagStateForUser$ } from "@bitwarden/common/desktop-native/services/autotype-feature-flags";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { UserId } from "@bitwarden/common/types/guid";

import { DesktopAutotypeGaPolicyService } from "./desktop-autotype-ga-policy.service";

jest.mock("@bitwarden/common/desktop-native/services/autotype-feature-flags", () => ({
  autotypeFeatureFlagStateForUser$: jest.fn(),
}));

describe("DesktopAutotypeGaPolicyService", () => {
  let service: DesktopAutotypeGaPolicyService;
  let authService: MockProxy<AuthService>;
  let policyService: MockProxy<PolicyService>;
  let configService: MockProxy<ConfigService>;

  let featureFlagSubject: BehaviorSubject<AutotypeFeatureFlagState>;
  let mockAuthStatusSubject: BehaviorSubject<AuthenticationStatus>;
  let mockPolicyAppliesSubject: BehaviorSubject<boolean>;
  let mockPoliciesSubject: BehaviorSubject<Policy[]>;

  const mockUserId = "user-123" as UserId;

  function record<T>(observable$: Observable<T>) {
    const emissions: T[] = [];
    const subscription = observable$.subscribe((value) => emissions.push(value));
    return { emissions, subscription };
  }

  beforeEach(() => {
    featureFlagSubject = new BehaviorSubject<AutotypeFeatureFlagState>(AutotypeFeatureFlagState.Ga);
    mockAuthStatusSubject = new BehaviorSubject<AuthenticationStatus>(
      AuthenticationStatus.Unlocked,
    );
    mockPolicyAppliesSubject = new BehaviorSubject<boolean>(false);
    mockPoliciesSubject = new BehaviorSubject<Policy[]>([]);

    authService = mock<AuthService>();
    policyService = mock<PolicyService>();
    configService = mock<ConfigService>();

    jest
      .mocked(autotypeFeatureFlagStateForUser$)
      .mockReturnValue(featureFlagSubject.asObservable());
    authService.authStatusFor$ = jest
      .fn()
      .mockImplementation((_: UserId) => mockAuthStatusSubject.asObservable());
    policyService.policyAppliesToUser$ = jest
      .fn()
      .mockReturnValue(mockPolicyAppliesSubject.asObservable());
    policyService.policiesByType$ = jest.fn().mockReturnValue(mockPoliciesSubject.asObservable());

    TestBed.configureTestingModule({
      providers: [
        DesktopAutotypeGaPolicyService,
        { provide: AuthService, useValue: authService },
        { provide: PolicyService, useValue: policyService },
        { provide: ConfigService, useValue: configService },
      ],
    });

    service = TestBed.inject(DesktopAutotypeGaPolicyService);
  });

  afterEach(() => {
    jest.clearAllMocks();
    featureFlagSubject.complete();
    mockAuthStatusSubject.complete();
    mockPolicyAppliesSubject.complete();
    mockPoliciesSubject.complete();
  });

  describe("autotypeGaDefaultSettingFor$", () => {
    const latest = (userId = mockUserId) =>
      firstValueFrom(service.autotypeGaDefaultSettingFor$(userId).pipe(take(1)));

    it("should emit null when feature flag is disabled", async () => {
      featureFlagSubject.next(AutotypeFeatureFlagState.Off);

      expect(await latest()).toBeNull();
      expect(autotypeFeatureFlagStateForUser$).toHaveBeenCalledWith(configService, mockUserId);
    });

    it("should emit null when the resolved feature flag state is Off even if the policy applies", async () => {
      mockPolicyAppliesSubject.next(true);
      featureFlagSubject.next(AutotypeFeatureFlagState.Off);

      expect(await latest()).toBeNull();
    });

    it("should emit null when the resolved feature flag state is Mvp even if the policy applies", async () => {
      mockPolicyAppliesSubject.next(true);
      featureFlagSubject.next(AutotypeFeatureFlagState.Mvp);

      expect(await latest()).toBeNull();
      expect(policyService.policyAppliesToUser$).not.toHaveBeenCalled();
    });

    it("should emit null when user is not unlocked", async () => {
      mockAuthStatusSubject.next(AuthenticationStatus.Locked);

      expect(await latest()).toBeNull();
    });

    it("should emit null when the policy does not apply to the user", async () => {
      mockPolicyAppliesSubject.next(false);

      expect(await latest()).toBeNull();
    });

    it("should emit true when the policy applies to the user", async () => {
      mockPolicyAppliesSubject.next(true);

      expect(await latest()).toBe(true);
    });

    it("should react to authentication status changes", () => {
      mockPolicyAppliesSubject.next(true);
      const { emissions, subscription } = record(service.autotypeGaDefaultSettingFor$(mockUserId));

      mockAuthStatusSubject.next(AuthenticationStatus.Locked);
      mockAuthStatusSubject.next(AuthenticationStatus.Unlocked);

      expect(emissions).toEqual([true, null, true]);
      subscription.unsubscribe();
    });

    it("should react to policy changes", () => {
      mockPolicyAppliesSubject.next(false);
      const { emissions, subscription } = record(service.autotypeGaDefaultSettingFor$(mockUserId));

      mockPolicyAppliesSubject.next(true);
      mockPolicyAppliesSubject.next(false);

      expect(emissions).toEqual([null, true, null]);
      subscription.unsubscribe();
    });

    it("emits null again if the feature flag turns off after emitting", () => {
      mockPolicyAppliesSubject.next(true);
      const { emissions, subscription } = record(service.autotypeGaDefaultSettingFor$(mockUserId));

      featureFlagSubject.next(AutotypeFeatureFlagState.Off);

      expect(emissions).toEqual([true, null]);
      subscription.unsubscribe();
    });

    it("does not re-emit when the effective value is unchanged", () => {
      mockPolicyAppliesSubject.next(true);
      const { emissions, subscription } = record(service.autotypeGaDefaultSettingFor$(mockUserId));

      mockPolicyAppliesSubject.next(true);
      mockAuthStatusSubject.next(AuthenticationStatus.Unlocked);

      expect(emissions).toEqual([true]);
      subscription.unsubscribe();
    });

    it("reads the flag, lock state and policy of the given user", async () => {
      mockPolicyAppliesSubject.next(true);

      await latest();

      expect(autotypeFeatureFlagStateForUser$).toHaveBeenCalledWith(configService, mockUserId);
      expect(authService.authStatusFor$).toHaveBeenCalledWith(mockUserId);
      expect(policyService.policyAppliesToUser$).toHaveBeenCalledWith(
        PolicyType.AutotypeGaPolicy,
        mockUserId,
      );
    });

    it("keeps each user's result separate", async () => {
      const lockedUserId = "user-456" as UserId;
      const lockedUserAuthStatusSubject = new BehaviorSubject<AuthenticationStatus>(
        AuthenticationStatus.Locked,
      );
      authService.authStatusFor$.mockImplementation((userId: UserId) =>
        userId === lockedUserId
          ? lockedUserAuthStatusSubject.asObservable()
          : mockAuthStatusSubject.asObservable(),
      );
      mockPolicyAppliesSubject.next(true);

      expect(await latest(mockUserId)).toBe(true);
      expect(await latest(lockedUserId)).toBeNull();

      lockedUserAuthStatusSubject.complete();
    });
  });

  describe("autotypeGaDefaultKeyboardShortcutFor$", () => {
    const policyWith = (data: unknown, enabled = true, organizationId = "org-1") =>
      ({ enabled, data, organizationId }) as Policy;

    const custom = (defaultKeyboardShortcut: unknown, organizationId = "org-1", enabled = true) =>
      policyWith({ shortcutOption: "custom", defaultKeyboardShortcut }, enabled, organizationId);

    const latest = () =>
      firstValueFrom(service.autotypeGaDefaultKeyboardShortcutFor$(mockUserId).pipe(take(1)));

    it("emits the enabled custom shortcut for the given user", async () => {
      mockPoliciesSubject.next([custom(["Super", "K"])]);

      expect(await latest()).toEqual(["Super", "K"]);
      expect(autotypeFeatureFlagStateForUser$).toHaveBeenCalledWith(configService, mockUserId);
      expect(authService.authStatusFor$).toHaveBeenCalledWith(mockUserId);
      expect(policyService.policiesByType$).toHaveBeenCalledWith(
        PolicyType.AutotypeGaPolicy,
        mockUserId,
      );
    });

    it("skips policies that do not yield a registerable custom shortcut", () => {
      const { emissions, subscription } = record(
        service.autotypeGaDefaultKeyboardShortcutFor$(mockUserId),
      );

      for (const policies of [
        [],
        [custom(["Super", "K"], "org-1", false)],
        [policyWith(null)],
        [
          policyWith({
            shortcutOption: "default",
            defaultKeyboardShortcut: ["Control", "Alt", "B"],
          }),
        ],
        [custom(["Shift", "1"])],
        [custom(["Control", "Bogus"])],
        [custom(["Alt", "Alt", "K"])],
        [custom(["Control", 5])],
      ]) {
        mockPoliciesSubject.next(policies);
      }

      mockPoliciesSubject.next([custom(["Super", "K"])]);
      mockPoliciesSubject.next([custom(["Super", "K"])]);
      mockPoliciesSubject.next([custom(["Alt", "Q"])]);

      expect(emissions).toEqual([null, ["Super", "K"], ["Alt", "Q"]]);
      subscription.unsubscribe();
    });

    it("uses the custom shortcut from the organization with the lowest id", async () => {
      mockPoliciesSubject.next([
        custom(["Alt", "Q"], "org-b"),
        custom(["Control", "L"], "org-0", false),
        policyWith(
          { shortcutOption: "default", defaultKeyboardShortcut: ["Control", "Alt", "B"] },
          true,
          "org-1",
        ),
        custom(["Super", "K"], "org-a"),
      ]);

      expect(await latest()).toEqual(["Super", "K"]);
    });

    it("emits null unless the GA flag is on for an unlocked account", async () => {
      mockPoliciesSubject.next([custom(["Super", "K"])]);
      featureFlagSubject.next(AutotypeFeatureFlagState.Mvp);

      expect(await latest()).toBeNull();
      expect(policyService.policiesByType$).not.toHaveBeenCalled();

      featureFlagSubject.next(AutotypeFeatureFlagState.Ga);
      mockAuthStatusSubject.next(AuthenticationStatus.Locked);
      expect(await latest()).toBeNull();
    });

    it("emits null while locked and the shortcut again after unlock", () => {
      mockPoliciesSubject.next([custom(["Super", "K"])]);
      const { emissions, subscription } = record(
        service.autotypeGaDefaultKeyboardShortcutFor$(mockUserId),
      );

      mockAuthStatusSubject.next(AuthenticationStatus.Locked);
      mockAuthStatusSubject.next(AuthenticationStatus.Unlocked);

      expect(emissions).toEqual([["Super", "K"], null, ["Super", "K"]]);
      subscription.unsubscribe();
    });
  });

  describe("autotypeGaAlwaysAskBeforeFillingFor$", () => {
    const policyWith = (data: unknown, enabled = true, organizationId = "org-1"): Policy =>
      ({ enabled, data, organizationId }) as Policy;

    const latest = () =>
      firstValueFrom(service.autotypeGaAlwaysAskBeforeFillingFor$(mockUserId).pipe(take(1)));

    it("is true when any enabled policy has an explicit true", async () => {
      mockPoliciesSubject.next([
        policyWith({ alwaysAskBeforeFilling: false }, true, "org-a"),
        policyWith({ alwaysAskBeforeFilling: true }, false, "org-0"),
        policyWith({ alwaysAskBeforeFilling: true }, true, "org-z"),
      ]);

      expect(await latest()).toBe(true);
      expect(autotypeFeatureFlagStateForUser$).toHaveBeenCalledWith(configService, mockUserId);
      expect(authService.authStatusFor$).toHaveBeenCalledWith(mockUserId);
      expect(policyService.policiesByType$).toHaveBeenCalledWith(
        PolicyType.AutotypeGaPolicy,
        mockUserId,
      );
    });

    it("is false when no enabled policy requires it", async () => {
      mockPoliciesSubject.next([
        policyWith(null),
        policyWith({ alwaysAskBeforeFilling: false }),
        policyWith({ alwaysAskBeforeFilling: true }, false),
      ]);

      expect(await latest()).toBe(false);
    });

    it("emits false while locked or when the GA flag is off", async () => {
      mockPoliciesSubject.next([policyWith({ alwaysAskBeforeFilling: true })]);
      featureFlagSubject.next(AutotypeFeatureFlagState.Mvp);

      expect(await latest()).toBe(false);

      featureFlagSubject.next(AutotypeFeatureFlagState.Ga);
      mockAuthStatusSubject.next(AuthenticationStatus.Locked);

      expect(await latest()).toBe(false);
    });
  });
});
