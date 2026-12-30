import { ChangeDetectionStrategy, Component, importProvidersFrom } from "@angular/core";
import { ActivatedRoute, NavigationEnd, Router } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { OrganizationId } from "@bitwarden/common/types/guid";

import { WebPremiumUpgradeNudgeService } from "../../../billing/services/web-premium-upgrade-nudge.service";
import { PreloadedEnglishI18nModule } from "../../../core/tests";
import { ReportsSharedModule } from "../../../dirt/reports";
import { SharedModule } from "../../../shared/shared.module";

import { ReportsHomeComponent } from "./reports-home.component";

const mockOrganizationId = "org-123" as OrganizationId;

@Component({
  selector: "app-header",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubHeaderComponent {}

export default {
  title: "Admin Console/Organizations/Reports/Reports Home",
  component: ReportsHomeComponent,
  decorators: [
    moduleMetadata({
      imports: [SharedModule, ReportsSharedModule, StubHeaderComponent, ReportsHomeComponent],
      providers: [
        {
          provide: WebPremiumUpgradeNudgeService,
          useValue: { openPremiumCheckout: async () => {} },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            params: of({ organizationId: mockOrganizationId }),
            data: of({ titleId: "reports" }),
          },
        },
      ],
    }),
    applicationConfig({
      providers: [
        importProvidersFrom(PreloadedEnglishI18nModule),
        {
          provide: AccountService,
          useValue: {
            activeAccount$: of({ id: "user-1", email: "user@example.com", name: "Test User" }),
          },
        },
        {
          provide: OrganizationService,
          useValue: {
            organizations$: () =>
              of([
                {
                  id: mockOrganizationId,
                  name: "Acme Corp",
                  enabled: true,
                  productTierType: ProductTierType.Enterprise,
                },
              ]),
          },
        },
        {
          provide: Router,
          useValue: {
            url: "/organizations/org-123/reports",
            events: of(
              new NavigationEnd(
                1,
                "/organizations/org-123/reports",
                "/organizations/org-123/reports",
              ),
            ),
          },
        },
      ],
    }),
  ],
} satisfies Meta<ReportsHomeComponent>;

type Story = StoryObj<ReportsHomeComponent>;

const render: Story["render"] = () => ({
  template: "<app-org-reports-home></app-org-reports-home>",
});

export const Default: Story = { render };
