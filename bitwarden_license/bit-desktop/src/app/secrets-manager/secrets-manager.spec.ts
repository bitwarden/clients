import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { TestBed } from "@angular/core/testing";
import { provideRouter, Route, Router } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, Observable, of, Subject } from "rxjs";

import { authGuard } from "@bitwarden/angular/auth/guards";
import { ProjectService, SecretService } from "@bitwarden/bit-sm";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { FeatureFlag, getFeatureFlagValue } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import {
  DialogService,
  LayoutComponent,
  SideNavService,
  ToastService,
} from "@bitwarden/components";
import { DesktopSideNavComponent } from "@bitwarden/desktop/app/layout/desktop-side-nav.component";
import {
  DESKTOP_PRODUCTS,
  DesktopProduct,
} from "@bitwarden/desktop/app/layout/product-switcher/desktop-product-switcher.component";
import { GlobalStateProvider } from "@bitwarden/state";

import { routes } from "../app-routing.module";

import { ProjectListService } from "./project-list.service";
import { SecretDetailService } from "./secret-detail.service";
import { SecretListService } from "./secret-list.service";
import { SecretsManagerLayoutComponent } from "./secrets-manager-layout.component";
import { productsFactory, secretsManagerProduct } from "./secrets-manager.product";
import { SecretsComponent } from "./secrets.component";

// The app-wide shells need session and window state; the nav content under test is ours.
@Component({
  selector: "bit-layout",
  template: "<ng-content />",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class LayoutStubComponent {
  readonly rounded = input(false);
}
@Component({
  selector: "app-side-nav",
  template: "<ng-content />",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class SideNavStubComponent {
  readonly headerBorder = input<string>();
}

function organization(name: string) {
  return Object.assign(Object.create(Organization.prototype) as Organization, {
    id: `org-${name.toLowerCase()}`,
    name,
    enabled: true,
    useSecretsManager: true,
    accessSecretsManager: true,
  });
}

describe("licensed desktop Secrets Manager", () => {
  let account: BehaviorSubject<{ id: string } | null>;
  let status: BehaviorSubject<AuthenticationStatus>;
  let flag: BehaviorSubject<boolean>;
  let orgs: BehaviorSubject<Organization[]>;
  const nextAccount = new Subject<Organization[]>();
  const organizations$ = jest.fn();
  const getFeatureFlag$ = jest.fn();

  const secretsManagerRoute = () => routes[0];
  const products$ = () => TestBed.inject<Observable<DesktopProduct[]>>(DESKTOP_PRODUCTS);
  const products = () =>
    TestBed.runInInjectionContext(() => toSignal(products$(), { requireSync: true }))();
  const url = () => TestBed.inject(Router).url;

  beforeEach(() => {
    account = new BehaviorSubject<{ id: string } | null>({ id: "first" });
    status = new BehaviorSubject<AuthenticationStatus>(AuthenticationStatus.Unlocked);
    flag = new BehaviorSubject(true);
    orgs = new BehaviorSubject([organization("Alpha"), organization("Beta")]);
    organizations$.mockReset().mockImplementation((id) => (id === "first" ? orgs : nextAccount));
    getFeatureFlag$.mockReset().mockReturnValue(flag);

    const secretList = mock<SecretListService>();
    secretList.list$.mockReturnValue(of({ status: "loaded", secrets: [] }));

    // The real route tree minus `authGuard` (asserted separately) and with the Secrets Manager
    // services stubbed; the route's own providers would otherwise shadow TestBed's.
    const route: Route = {
      ...secretsManagerRoute(),
      canActivate: secretsManagerRoute().canActivate!.filter((guard) => guard !== authGuard),
      providers: [
        { provide: SecretListService, useValue: secretList },
        { provide: SecretDetailService, useValue: mock<SecretDetailService>() },
        { provide: ProjectListService, useValue: mock<ProjectListService>() },
      ],
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([route, { path: "", pathMatch: "full", children: [] }]),
        { provide: DESKTOP_PRODUCTS, useFactory: productsFactory },
        { provide: AccountService, useValue: { activeAccount$: account } },
        { provide: AuthService, useValue: { authStatusFor$: () => status } },
        { provide: OrganizationService, useValue: { organizations$ } },
        { provide: ConfigService, useValue: { getFeatureFlag$ } },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: GlobalStateProvider, useValue: new FakeGlobalStateProvider() },
      ],
    }).overrideComponent(SecretsManagerLayoutComponent, {
      remove: { imports: [DesktopSideNavComponent, LayoutComponent] },
      add: { imports: [SideNavStubComponent, LayoutStubComponent] },
    });
  });

  it("requires the desktop auth guard and defaults off", () => {
    expect(secretsManagerRoute().canActivate).toContain(authGuard);
    expect(getFeatureFlagValue(null, FeatureFlag.SmDesktop)).toBe(false);
  });

  it("scopes the Secrets Manager services to its route", () => {
    const provided = (secretsManagerRoute().providers ?? []).map(
      (provider) => (provider as { provide: unknown }).provide ?? provider,
    );
    expect(provided).toEqual(
      expect.arrayContaining([
        SecretService,
        ProjectService,
        SecretListService,
        SecretDetailService,
        ProjectListService,
      ]),
    );
  });

  it("offers the product to an eligible user", () => {
    expect(products()).toEqual([secretsManagerProduct]);
    expect(getFeatureFlag$).toHaveBeenCalledWith(FeatureFlag.SmDesktop);
  });

  it("opens the first eligible organization's secrets, sorted by name", async () => {
    orgs.next([organization("Beta"), organization("Alpha")]);
    const harness = await RouterTestingHarness.create("/secrets-manager");

    expect(url()).toBe("/secrets-manager/org-alpha/secrets");
    expect(
      harness.fixture.debugElement.query((el) => el.componentInstance instanceof SecretsComponent),
    ).toBeTruthy();
  });

  it("shows the open organization and the others in the Secrets Manager nav", async () => {
    const harness = await RouterTestingHarness.create("/secrets-manager/org-beta/secrets");
    TestBed.inject(SideNavService).open.set(true);
    harness.detectChanges();
    const layout = harness.fixture.debugElement.query(
      (el) => el.componentInstance instanceof SecretsManagerLayoutComponent,
    );
    const nav = layout.nativeElement as HTMLElement;
    const switcher = nav.querySelector("bit-nav-group");

    expect(switcher?.getAttribute("slot")).toBe("header");
    expect(switcher?.textContent).toContain("Beta");
    expect(switcher?.textContent).not.toContain("Alpha");

    layout.componentInstance["organizationSwitcherOpen"].set(true);
    harness.detectChanges();
    expect(switcher?.textContent).toContain("Alpha");
    expect(nav.textContent).toContain("secrets");
    expect(nav.textContent).toContain("projects");
  });

  it("redirects an ineligible organization to the first eligible one", async () => {
    await RouterTestingHarness.create("/secrets-manager/org-unknown/secrets");
    expect(url()).toBe("/secrets-manager/org-alpha/secrets");
  });

  it.each([
    ["no account", () => account.next(null)],
    ["logged out", () => status.next(AuthenticationStatus.LoggedOut)],
    ["locked", () => status.next(AuthenticationStatus.Locked)],
    ["flag off", () => flag.next(false)],
    ["no confirmed organizations", () => orgs.next([])],
    [
      "disabled organization",
      () => orgs.next([Object.assign(organization("Alpha"), { enabled: false })]),
    ],
    [
      "no entitlement",
      () => orgs.next([Object.assign(organization("Alpha"), { useSecretsManager: false })]),
    ],
    [
      "no user access",
      () => orgs.next([Object.assign(organization("Alpha"), { accessSecretsManager: false })]),
    ],
    ["organization lookup failed", () => orgs.error(new Error("unavailable"))],
  ] as const)("hides the product and rejects direct links with %s", async (_, deny) => {
    deny();
    expect(products()).toEqual([]);
    await RouterTestingHarness.create("/secrets-manager/org-alpha/secrets");
    expect(url()).toBe("/");
  });

  it("drops stale access immediately on account switch", () => {
    const values: DesktopProduct[][] = [];
    const subscription = products$().subscribe((value) => values.push(value));
    account.next({ id: "second" });
    expect(organizations$).toHaveBeenLastCalledWith("second");
    orgs.next([organization("Alpha")]);
    expect(values.at(-1)).toEqual([]);
    nextAccount.next([organization("Alpha")]);
    expect(values.at(-1)).toEqual([secretsManagerProduct]);
    subscription.unsubscribe();
  });

  it.each([
    ["revocation", () => orgs.next([])],
    ["lock", () => status.next(AuthenticationStatus.Locked)],
    ["logout", () => account.next(null)],
    ["account switch", () => account.next({ id: "second" })],
    ["flag disabled", () => flag.next(false)],
  ] as const)("leaves Secrets Manager on %s", async (_, revoke) => {
    const harness = await RouterTestingHarness.create("/secrets-manager/org-alpha/secrets");
    const navigate = jest.spyOn(TestBed.inject(Router), "navigateByUrl");
    revoke();
    await harness.fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith("/", { replaceUrl: true });
  });

  it("moves to another organization when only the open one loses access", async () => {
    const harness = await RouterTestingHarness.create("/secrets-manager/org-beta/secrets");
    orgs.next([organization("Alpha")]);
    await harness.fixture.whenStable();
    expect(url()).toBe("/secrets-manager/org-alpha/secrets");
  });
});
