import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, input, NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { NotPremiumDirective } from "@bitwarden/angular/billing/directives/not-premium.directive";
import { JslibModule } from "@bitwarden/angular/jslib.module";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { TreeNode } from "@bitwarden/common/vault/models/domain/tree-node";
import {
  VaultFilterServiceAbstraction as VaultFilterService,
  VaultFilter,
  VaultFilterSection,
  VaultFilterType,
  CoachmarkService,
} from "@bitwarden/vault";

import { VAULT_CONTROLLED_ACCESS_FILTER } from "../../../vault-controlled-access-filter.token";

import { VAULT_FILTER_GATED_COLLECTION_INDICATOR } from "./pam/vault-filter-gated-collection-indicator.token";
import { VaultFilterSectionComponent } from "./vault-filter-section.component";

@Component({
  selector: "app-test-gated-indicator",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span data-testid="gated-indicator">{{ collection()?.id }}</span>`,
})
class TestGatedIndicatorComponent {
  readonly collection = input<{ id?: string } | null>(null);
}

function collectionSection(): VaultFilterSection {
  const head = { id: "AllCollections", name: "collections" } as unknown as VaultFilterType;
  const headNode = new TreeNode<VaultFilterType>(head, null);
  const child = { id: "collection-1", name: "Engineering" } as unknown as VaultFilterType;
  headNode.children.push(new TreeNode<VaultFilterType>(child, headNode, "Engineering"));

  return {
    data$: of(headNode),
    header: { showHeader: false, isSelectable: false },
    action: jest.fn(),
  } as unknown as VaultFilterSection;
}

describe("VaultFilterSectionComponent", () => {
  let fixture: ComponentFixture<VaultFilterSectionComponent>;

  function create(options: { provideIndicator: boolean; isCollectionFilter: boolean }): void {
    TestBed.configureTestingModule({
      imports: [CommonModule, JslibModule],
      declarations: [VaultFilterSectionComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: VaultFilterService, useValue: vaultFilterService },
        { provide: CoachmarkService, useValue: mock<CoachmarkService>() },
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" as UserId }) } },
        { provide: I18nService, useValue: { t: (key: string): string => key } },
        ...(options.provideIndicator
          ? [
              {
                provide: VAULT_FILTER_GATED_COLLECTION_INDICATOR,
                useValue: TestGatedIndicatorComponent,
              },
            ]
          : []),
      ],
    });

    fixture = TestBed.createComponent(VaultFilterSectionComponent);
    fixture.componentInstance.activeFilter = {} as never;
    fixture.componentInstance.isCollectionFilter = options.isCollectionFilter;
    fixture.componentRef.setInput("section", collectionSection());
    fixture.detectChanges();
  }

  function indicator(): HTMLElement | null {
    return fixture.nativeElement.querySelector("[data-testid='gated-indicator']");
  }

  const vaultFilterService = mock<VaultFilterService>();

  beforeEach(() => {
    TestBed.resetTestingModule();
    vaultFilterService.collapsedFilterNodes$ = of(new Set<string>());
  });

  it("mounts the provided indicator for each collection node", () => {
    create({ provideIndicator: true, isCollectionFilter: true });

    expect(indicator()?.textContent).toBe("collection-1");
  });

  it("mounts nothing when no host provides the indicator", () => {
    create({ provideIndicator: false, isCollectionFilter: true });

    expect(indicator()).toBeNull();
  });

  it("mounts nothing for a section that is not the collection filter", () => {
    create({ provideIndicator: true, isCollectionFilter: false });

    expect(indicator()).toBeNull();
  });
});

describe("VaultFilterSectionComponent controlled access selection", () => {
  const vaultFilterService = mock<VaultFilterService>();

  function create(
    offeredIds: string[] | null,
    activeFilter: Partial<VaultFilter> = {},
  ): VaultFilterSectionComponent {
    TestBed.resetTestingModule();
    vaultFilterService.collapsedFilterNodes$ = of(new Set<string>());

    TestBed.configureTestingModule({
      imports: [CommonModule, JslibModule],
      declarations: [VaultFilterSectionComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: VaultFilterService, useValue: vaultFilterService },
        { provide: CoachmarkService, useValue: mock<CoachmarkService>() },
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" as UserId }) } },
        { provide: I18nService, useValue: { t: (key: string): string => key } },
        ...(offeredIds == null
          ? []
          : [
              {
                provide: VAULT_CONTROLLED_ACCESS_FILTER,
                useValue: {
                  options$: of(offeredIds.map((id) => ({ id, name: id, icon: "bwi-key" }))),
                  narrow$: jest.fn(),
                },
              },
            ]),
      ],
    });

    const fixture = TestBed.createComponent(VaultFilterSectionComponent);
    fixture.componentInstance.activeFilter = activeFilter as VaultFilter;
    fixture.componentRef.setInput("section", collectionSection());
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  const allItemsNode = new TreeNode<VaultFilterType>(
    { id: "AllItems", name: "allItems" } as unknown as VaultFilterType,
    null,
  );

  it("selects All items when the controlled access id is no longer offered", () => {
    const component = create([], { controlledAccessId: "privileged" });

    expect(component.isNodeSelected(allItemsNode)).toBe(true);
  });

  it("selects All items when no host fills the controlled access seam", () => {
    const component = create(null, { controlledAccessId: "privileged" });

    expect(component.isNodeSelected(allItemsNode)).toBe(true);
  });

  it("leaves All items unselected while the controlled access id is offered", () => {
    const component = create(["privileged"], { controlledAccessId: "privileged" });

    expect(component.isNodeSelected(allItemsNode)).toBe(false);
  });

  it("leaves All items unselected when a cipher type is also in the URL", () => {
    const component = create([], { cipherTypeId: "login", controlledAccessId: "gone" });

    expect(component.isNodeSelected(allItemsNode)).toBe(false);
  });
});

describe("VaultFilterSectionComponent premium badge", () => {
  const vaultFilterService = mock<VaultFilterService>();
  let fixture: ComponentFixture<VaultFilterSectionComponent>;

  async function create(
    premiumOptions: VaultFilterSection["premiumOptions"],
    premium = false,
  ): Promise<void> {
    TestBed.resetTestingModule();
    vaultFilterService.collapsedFilterNodes$ = of(new Set<string>());

    TestBed.configureTestingModule({
      imports: [CommonModule, JslibModule, NotPremiumDirective],
      declarations: [VaultFilterSectionComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: VaultFilterService, useValue: vaultFilterService },
        { provide: CoachmarkService, useValue: mock<CoachmarkService>() },
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" as UserId }) } },
        {
          provide: BillingAccountProfileStateService,
          useValue: { hasPremiumFromAnySource$: () => of(premium) },
        },
        { provide: I18nService, useValue: { t: (key: string): string => key } },
      ],
    });

    fixture = TestBed.createComponent(VaultFilterSectionComponent);
    fixture.componentInstance.activeFilter = {} as never;
    fixture.componentRef.setInput("section", { ...collectionSection(), premiumOptions });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const upgradeButton = (): HTMLButtonElement | null =>
    fixture.nativeElement.querySelector(
      "#vault-filter-section_button_premium-upgrade-collection-1",
    );

  it("wraps the badge in a button that runs the badge action", async () => {
    const badgeAction = jest.fn().mockResolvedValue(undefined);
    await create({ showBadgeForNonPremium: true, badgeAction });

    upgradeButton()!.click();

    expect(upgradeButton()!.querySelector("app-premium-badge")).not.toBeNull();
    expect(badgeAction).toHaveBeenCalledTimes(1);
  });

  it("renders no badge button for a Premium user", async () => {
    await create({ showBadgeForNonPremium: true, badgeAction: jest.fn() }, true);

    expect(upgradeButton()).toBeNull();
  });

  it("renders the badge on its own without a badge action", async () => {
    await create({ showBadgeForNonPremium: true });

    expect(upgradeButton()).toBeNull();
    expect(fixture.nativeElement.querySelector("app-premium-badge")).not.toBeNull();
  });
});
