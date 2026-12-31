import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom, Subscription } from "rxjs";

import { Region } from "@bitwarden/common/platform/abstractions/environment.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import {
  FakeAccountService,
  FakeStateProvider,
  mockAccountServiceWith,
} from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import {
  createManagementProfile,
  DefaultManagedSettingsService,
  ManagedSettingsService,
} from "@bitwarden/managed-settings";

import { GroupPolicyEnvironment } from "../../admin-console/types/group-policy-environment";
import { devFlagEnabled, devFlagValue } from "../flags";

import { BrowserEnvironmentService } from "./browser-environment.service";

jest.mock("../flags", () => ({
  ...jest.requireActual("../flags"),
  devFlagEnabled: jest.fn(),
  devFlagValue: jest.fn(),
}));

const devFlagEnabledMock = devFlagEnabled as jest.Mock;
const devFlagValueMock = devFlagValue as jest.Mock;

describe("BrowserEnvironmentService", () => {
  let managedSettingsService: MockProxy<ManagedSettingsService>;
  let accountService: FakeAccountService;
  let stateProvider: FakeStateProvider;
  let service: BrowserEnvironmentService;

  /** Makes `get` answer from `settings`, keyed by dotted key, as the real profile would. */
  function managed(settings: Record<string, string>) {
    managedSettingsService.get.mockImplementation((key) => settings[key]);
  }

  beforeEach(() => {
    devFlagEnabledMock.mockReturnValue(false);
    managedSettingsService = mock<ManagedSettingsService>();
    managedSettingsService.get.mockReturnValue(undefined);
    accountService = mockAccountServiceWith(Utils.newGuid() as UserId);
    stateProvider = new FakeStateProvider(accountService);

    service = new BrowserEnvironmentService(stateProvider, accountService, managedSettingsService);
  });

  describe("getManagedEnvironment", () => {
    it("decodes every managed environment leaf into the matching field", () => {
      managed({
        "environment.base": '"https://vault.example.com"',
        "environment.webVault": '"https://web.example.com"',
        "environment.api": '"https://api.example.com"',
        "environment.identity": '"https://identity.example.com"',
        "environment.icons": '"https://icons.example.com"',
        "environment.notifications": '"https://notifications.example.com"',
        "environment.events": '"https://events.example.com"',
      });

      expect(service.getManagedEnvironment()).toEqual({
        base: "https://vault.example.com",
        webVault: "https://web.example.com",
        api: "https://api.example.com",
        identity: "https://identity.example.com",
        icons: "https://icons.example.com",
        notifications: "https://notifications.example.com",
        events: "https://events.example.com",
      });
    });

    it("returns only the fields the profile carries", () => {
      managed({ "environment.base": '"https://vault.example.com"' });

      expect(service.getManagedEnvironment()).toEqual({
        base: "https://vault.example.com",
      });
    });

    it("keeps an empty string, because presence in the profile means the value is forced", () => {
      managed({ "environment.base": '""' });

      expect(service.getManagedEnvironment()).toEqual({ base: "" });
    });

    it("ignores a managed key outside the environment namespace", () => {
      managed({ "generator.password.length": "20" });

      expect(service.getManagedEnvironment()).toBeNull();
    });

    it("returns null when no environment key is managed", () => {
      expect(service.getManagedEnvironment()).toBeNull();
    });

    it("returns the dev flag value unchanged when managedEnvironment is enabled", () => {
      const devEnvironment = { base: "https://localhost:8080" };
      devFlagEnabledMock.mockReturnValue(true);
      devFlagValueMock.mockReturnValue(devEnvironment);

      expect(service.getManagedEnvironment()).toBe(devEnvironment);
      expect(managedSettingsService.get).not.toHaveBeenCalled();
    });
  });

  describe("setUrlsToManagedEnvironment", () => {
    it("applies the given urls as the self-hosted environment", async () => {
      await service.setUrlsToManagedEnvironment({
        base: "https://vault.example.com",
        api: "https://api.example.com",
      });

      const environment = await firstValueFrom(service.environment$);
      expect(environment.getUrls()).toMatchObject({
        base: "https://vault.example.com",
        api: "https://api.example.com",
      });
    });

    /** Applies the given policy and returns the environment the client now uses. */
    async function applyPolicy(policy: GroupPolicyEnvironment) {
      await service.setUrlsToManagedEnvironment(policy);

      return await firstValueFrom(service.environment$);
    }

    describe("when the urls belong to a Bitwarden cloud region", () => {
      it.each([
        {
          name: "EU with only base",
          policy: { base: "https://vault.bitwarden.eu" },
          region: Region.EU,
          hostname: "bitwarden.eu",
        },
        {
          name: "EU with base and notifications, as the docs describe",
          policy: {
            base: "https://vault.bitwarden.eu",
            notifications: "https://notifications.bitwarden.eu",
          },
          region: Region.EU,
          hostname: "bitwarden.eu",
        },
        {
          name: "EU with every key set to the region's own urls",
          policy: {
            base: "https://vault.bitwarden.eu",
            webVault: "https://vault.bitwarden.eu",
            api: "https://api.bitwarden.eu",
            identity: "https://identity.bitwarden.eu",
            icons: "https://icons.bitwarden.eu",
            notifications: "https://notifications.bitwarden.eu",
            events: "https://events.bitwarden.eu",
          },
          region: Region.EU,
          hostname: "bitwarden.eu",
        },
        {
          name: "US with only base",
          policy: { base: "https://vault.bitwarden.com" },
          region: Region.US,
          hostname: "bitwarden.com",
        },
        {
          name: "Gov with only base",
          policy: { base: "https://vault.bitwarden-gov.com" },
          region: Region.Gov,
          hostname: "bitwarden-gov.com",
        },
      ])("selects the region for $name", async ({ policy, region, hostname }) => {
        const environment = await applyPolicy(policy);

        expect(environment.getRegion()).toBe(region);
        expect(environment.getHostname()).toBe(hostname);
        expect(environment.isCloud()).toBe(true);
      });

      it.each([
        { name: "a trailing slash", base: "https://vault.bitwarden.eu/" },
        { name: "no scheme", base: "vault.bitwarden.eu" },
        { name: "upper case", base: "https://Vault.Bitwarden.EU" },
        { name: "surrounding whitespace", base: " https://vault.bitwarden.eu " },
        { name: "a trailing slash and trailing whitespace", base: "https://vault.bitwarden.eu/ " },
        { name: "all of the above", base: " Vault.Bitwarden.EU/ " },
      ])("still selects EU when base has $name", async ({ base }) => {
        const environment = await applyPolicy({ base });

        expect(environment.getRegion()).toBe(Region.EU);
        expect(environment.isCloud()).toBe(true);
      });

      it("selects the region when only keys other than base are set and all of them match", async () => {
        const environment = await applyPolicy({
          api: "https://api.bitwarden.eu",
          notifications: "https://notifications.bitwarden.eu",
        });

        expect(environment.getRegion()).toBe(Region.EU);
        expect(environment.isCloud()).toBe(true);
      });

      it("ignores keys that are set to an empty string", async () => {
        const environment = await applyPolicy({ base: "https://vault.bitwarden.eu", icons: "" });

        expect(environment.getRegion()).toBe(Region.EU);
      });

      it("uses the region's own urls instead of urls derived from base", async () => {
        const environment = await applyPolicy({ base: "https://vault.bitwarden.eu" });

        expect(environment.getNotificationsUrl()).toBe("https://notifications.bitwarden.eu");
        expect(environment.getApiUrl()).toBe("https://api.bitwarden.eu");
      });
    });

    describe("when the urls do not belong to a Bitwarden cloud region", () => {
      it("keeps a real self-hosted server as self-hosted", async () => {
        const environment = await applyPolicy({ base: "https://bitwarden.mycompany.com" });

        expect(environment.getRegion()).toBe(Region.SelfHosted);
        expect(environment.getHostname()).toBe("bitwarden.mycompany.com");
        expect(environment.isCloud()).toBe(false);
        expect(environment.getUrls().base).toBe("https://bitwarden.mycompany.com");
      });

      it("keeps every managed url for a self-hosted server", async () => {
        const environment = await applyPolicy({
          base: "https://bitwarden.mycompany.com",
          notifications: "https://notifications.mycompany.com",
        });

        expect(environment.getRegion()).toBe(Region.SelfHosted);
        expect(environment.getUrls().base).toBe("https://bitwarden.mycompany.com");
        expect(environment.getUrls().notifications).toBe("https://notifications.mycompany.com");
      });

      it("stays self-hosted when one url points elsewhere, so a custom url is never dropped", async () => {
        const environment = await applyPolicy({
          base: "https://vault.bitwarden.eu",
          icons: "https://icons.mycompany.com",
        });

        expect(environment.getRegion()).toBe(Region.SelfHosted);
        expect(environment.getUrls().base).toBe("https://vault.bitwarden.eu");
        expect(environment.getUrls().icons).toBe("https://icons.mycompany.com");
      });

      it("stays self-hosted when notifications points at a different region", async () => {
        const environment = await applyPolicy({
          base: "https://vault.bitwarden.eu",
          notifications: "https://notifications.bitwarden.com",
        });

        expect(environment.getRegion()).toBe(Region.SelfHosted);
      });

      it("stays self-hosted when a url is only equivalent to the region's url", async () => {
        const environment = await applyPolicy({
          base: "https://vault.bitwarden.eu",
          api: "https://vault.bitwarden.eu/api",
        });

        expect(environment.getRegion()).toBe(Region.SelfHosted);
      });

      it("does not treat an insecure scheme as the cloud region", async () => {
        const environment = await applyPolicy({ base: "http://vault.bitwarden.eu" });

        expect(environment.getRegion()).toBe(Region.SelfHosted);
      });

      it("does not treat a look-alike host as the cloud region", async () => {
        const environment = await applyPolicy({ base: "https://vault.bitwarden.eu.example.com" });

        expect(environment.getRegion()).toBe(Region.SelfHosted);
        expect(environment.isCloud()).toBe(false);
      });
    });

    it("keeps the existing behavior for a policy without any url", async () => {
      const environment = await applyPolicy({});

      // Nothing to match and nothing to save as self-hosted, so the default region applies.
      expect(environment.getRegion()).toBe(Region.US);
    });
  });

  describe("managedEnvironment$", () => {
    // The real service is used rather than a mock: `managedEnvironment$` is built on `get$`, and a
    // mocked `get$` returns undefined, which `combineLatest` cannot subscribe to.
    let realManagedSettingsService: DefaultManagedSettingsService;
    let emissions: (GroupPolicyEnvironment | null)[];
    let subscription: Subscription;

    /** Pushes a profile the way `BrowserManagedConfigReader` would. */
    function push(source: Record<string, unknown>) {
      realManagedSettingsService.updateProfile(createManagementProfile(source));
    }

    function subscribe() {
      subscription = service.managedEnvironment$.subscribe((e) => emissions.push(e));
    }

    beforeEach(() => {
      emissions = [];
      realManagedSettingsService = new DefaultManagedSettingsService(Promise.resolve());
      service = new BrowserEnvironmentService(
        stateProvider,
        accountService,
        realManagedSettingsService,
      );
    });

    afterEach(() => subscription?.unsubscribe());

    it("emits the administrator's environment already in the profile when subscribed", () => {
      push({ environment: { base: "https://vault.example.com" } });

      subscribe();

      expect(emissions).toEqual([{ base: "https://vault.example.com" }]);
    });

    it("emits a policy that arrives after subscribing", () => {
      subscribe();

      push({ environment: { base: "https://vault.example.com" } });

      expect(emissions).toEqual([null, { base: "https://vault.example.com" }]);
    });

    it("emits once for a policy that changes several urls at the same time", () => {
      push({ environment: { base: "https://vault.example.com" } });
      subscribe();
      emissions.length = 0;

      push({
        environment: {
          base: "https://new.example.com",
          api: "https://api.example.com",
          identity: "https://identity.example.com",
        },
      });

      expect(emissions).toEqual([
        {
          base: "https://new.example.com",
          api: "https://api.example.com",
          identity: "https://identity.example.com",
        },
      ]);
    });

    it("emits null when the profile carries no environment key", () => {
      push({ generator: { password: { length: 20 } } });

      subscribe();

      expect(emissions).toEqual([null]);
    });

    it("does not re-emit when a push changes only a key outside the environment namespace", () => {
      push({ environment: { base: "https://vault.example.com" } });
      subscribe();
      emissions.length = 0;

      push({
        environment: { base: "https://vault.example.com" },
        generator: { password: { length: 20 } },
      });

      expect(emissions).toEqual([]);
    });

    it("does not re-emit when the same policy is pushed twice", () => {
      push({ environment: { base: "https://vault.example.com" } });
      subscribe();
      emissions.length = 0;

      push({ environment: { base: "https://vault.example.com" } });

      expect(emissions).toEqual([]);
    });

    it("emits the dev flag environment even though the profile is empty", () => {
      const devEnvironment = { base: "https://localhost:8080" };
      devFlagEnabledMock.mockReturnValue(true);
      devFlagValueMock.mockReturnValue(devEnvironment);

      subscribe();

      expect(emissions).toEqual([devEnvironment]);
    });
  });
});
