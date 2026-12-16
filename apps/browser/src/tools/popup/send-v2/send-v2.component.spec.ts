import { CommonModule } from "@angular/common";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { RouterTestingModule } from "@angular/router/testing";
import { MockProxy, mock } from "jest-mock-extended";
import { of, BehaviorSubject } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { JslibModule } from "@bitwarden/angular/jslib.module";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { SearchService } from "@bitwarden/common/vault/abstractions/search.service";
import { ButtonModule, StatusLockupComponent } from "@bitwarden/components";
import {
  NewSendDropdownComponent,
  SendListItemsContainerComponent,
  SendItemsService,
  SendSearchComponent,
  SendListFiltersComponent,
  SendListFiltersService,
  SendPolicyService,
} from "@bitwarden/send-ui";

import { CurrentAccountComponent } from "../../../auth/popup/account-switching/current-account.component";
import { PremiumTrialBerryService } from "../../../billing/popup/premium-trial/premium-trial-berry.service";
import { PopOutComponent } from "../../../platform/popup/components/pop-out.component";
import { PopupHeaderComponent } from "../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../platform/popup/layout/popup-page.component";
import { PopupRouterCacheService } from "../../../platform/popup/view-cache/popup-router-cache.service";

import { SendState, SendV2Component } from "./send-v2.component";

describe("SendV2Component", () => {
  let component: SendV2Component;
  let fixture: ComponentFixture<SendV2Component>;
  let sendItemsService: MockProxy<SendItemsService>;
  let sendListFiltersService: SendListFiltersService;
  let sendListFiltersServiceFilters$: BehaviorSubject<{ sendType: SendType | null }>;
  let sendItemsServiceEmptyList$: BehaviorSubject<boolean>;
  let sendItemsServiceNoFilteredResults$: BehaviorSubject<boolean>;

  beforeEach(async () => {
    sendListFiltersServiceFilters$ = new BehaviorSubject({ sendType: null });
    sendItemsServiceEmptyList$ = new BehaviorSubject(false);
    sendItemsServiceNoFilteredResults$ = new BehaviorSubject(false);

    sendItemsService = mock<SendItemsService>({
      filteredAndSortedSends$: of([
        { id: "1", name: "Send A" },
        { id: "2", name: "Send B" },
      ] as SendView[]),
      loading$: of(false),
      latestSearchText$: of(""),
    });

    sendListFiltersService = new SendListFiltersService(mock(), new FormBuilder());

    sendListFiltersService.filters$ = sendListFiltersServiceFilters$;
    sendItemsService.emptyList$ = sendItemsServiceEmptyList$;
    sendItemsService.noFilteredResults$ = sendItemsServiceNoFilteredResults$;

    await TestBed.configureTestingModule({
      imports: [
        CommonModule,
        RouterTestingModule,
        JslibModule,
        ReactiveFormsModule,
        ButtonModule,
        StatusLockupComponent,
        NewSendDropdownComponent,
        SendListItemsContainerComponent,
        SendListFiltersComponent,
        SendSearchComponent,
        SendV2Component,
        PopupPageComponent,
        PopupHeaderComponent,
        PopOutComponent,
        CurrentAccountComponent,
      ],
      providers: [
        // The trial chip in the header asks this whether it has anything to show.
        { provide: PremiumTrialEndPromptService, useValue: { chipVisible$: () => of(false) } },
        // Decides whether "Create Send" carries a reverse Premium trial's teal dot; no trial here.
        { provide: PremiumTrialBerryService, useValue: { visible$: () => of(new Set()) } },
        {
          provide: AccountService,
          useValue: {
            activeAccount$: of({
              id: "123",
              ...mockAccountInfoWith({
                email: "test@email.com",
                name: "Test User",
              }),
            }),
          },
        },
        {
          provide: AuthService,
          useValue: mock<AuthService>({
            activeAccountStatus$: of(AuthenticationStatus.Unlocked),
          }),
        },
        {
          provide: AvatarService,
          useValue: mock<AvatarService>({ avatarColor$: of(null) }),
        },
        {
          provide: BillingAccountProfileStateService,
          // premiumTrial$ is read by the trial chip in the header; null renders nothing.
          useValue: { hasPremiumFromAnySource$: of(false), premiumTrial$: () => of(null) },
        },
        { provide: EnvironmentService, useValue: mock<EnvironmentService>() },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: SendApiService, useValue: mock<SendApiService>() },
        { provide: SendItemsService, useValue: mock<SendItemsService>() },
        { provide: SearchService, useValue: { isSendSearching$: of(false) } },
        { provide: SendService, useValue: { sendViews$: new BehaviorSubject<SendView[]>([]) } },
        { provide: SendItemsService, useValue: sendItemsService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: SendListFiltersService, useValue: sendListFiltersService },
        { provide: PopupRouterCacheService, useValue: mock<PopupRouterCacheService>() },
        { provide: ConfigService, useValue: { getFeatureFlag$: () => of(false) } },
        {
          provide: SendPolicyService,
          useValue: {
            disableSend$: of(false),
            allowedSendTypes$: of([SendType.Text, SendType.File]),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SendV2Component);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  it("should update the title based on the current filter", () => {
    sendListFiltersServiceFilters$.next({ sendType: SendType.File });
    fixture.detectChanges();
    expect(component["title"]).toBe("fileSends");
  });

  it("should set listState to Empty when emptyList$ emits true", () => {
    sendItemsServiceEmptyList$.next(true);
    fixture.detectChanges();
    expect(component["listState"]).toBe(SendState.Empty);
  });

  it("should set listState to NoResults when noFilteredResults$ emits true", () => {
    sendItemsServiceNoFilteredResults$.next(true);
    fixture.detectChanges();
    expect(component["listState"]).toBe(SendState.NoResults);
  });
});
