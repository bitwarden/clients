import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { BehaviorSubject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { NavigationModule } from "@bitwarden/components";
import { SendListFiltersService } from "@bitwarden/send-ui";
import { GlobalStateProvider } from "@bitwarden/state";

import { SendFiltersNavComponent } from "./send-filters-nav.component";

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class DummyComponent {}

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: jest.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
});

describe("SendFiltersNavComponent", () => {
  const fakeGlobalStateProvider = new FakeGlobalStateProvider();
  let component: SendFiltersNavComponent;
  let fixture: ComponentFixture<SendFiltersNavComponent>;
  let harness: RouterTestingHarness;
  let filterFormValueSubject: BehaviorSubject<{ sendType: SendType | null }>;
  let mockSendListFiltersService: Partial<SendListFiltersService>;

  beforeEach(async () => {
    filterFormValueSubject = new BehaviorSubject<{ sendType: SendType | null }>({
      sendType: null,
    });

    mockSendListFiltersService = {
      filterForm: {
        value: { sendType: null },
        valueChanges: filterFormValueSubject.asObservable(),
        patchValue: jest.fn((value) => {
          mockSendListFiltersService.filterForm.value = {
            ...mockSendListFiltersService.filterForm.value,
            ...value,
          };
          filterFormValueSubject.next(mockSendListFiltersService.filterForm.value);
        }),
      } as any,
      filters$: filterFormValueSubject.asObservable(),
    };

    await TestBed.configureTestingModule({
      imports: [SendFiltersNavComponent, NavigationModule],
      providers: [
        provideRouter([
          { path: "vault", component: DummyComponent },
          { path: "send", component: DummyComponent },
        ]),
        { provide: GlobalStateProvider, useValue: fakeGlobalStateProvider },
        {
          provide: SendListFiltersService,
          useValue: mockSendListFiltersService,
        },
        {
          provide: I18nService,
          useValue: {
            t: jest.fn((key) => key),
          },
        },
      ],
    }).compileComponents();

    // Create harness and navigate to initial route
    harness = await RouterTestingHarness.create("/vault");

    // Create the component fixture separately (not a routed component)
    fixture = TestBed.createComponent(SendFiltersNavComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("creates component", () => {
    expect(component).toBeTruthy();
  });

  it("renders a bit-nav-item with the Send icon", () => {
    const navItem = fixture.nativeElement.querySelector("bit-nav-item");

    expect(navItem).toBeTruthy();
    expect(navItem.getAttribute("icon")).toBe("bwi-send");
  });

  describe("selectTypeAndNavigate", () => {
    it("clears the sendType filter when called with no parameter", async () => {
      await component["selectTypeAndNavigate"]();

      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: null,
      });
    });

    it("updates filter form with Text type", async () => {
      await component["selectTypeAndNavigate"](SendType.Text);

      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: SendType.Text,
      });
    });

    it("updates filter form with File type", async () => {
      await component["selectTypeAndNavigate"](SendType.File);

      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: SendType.File,
      });
    });

    it("navigates to /send when not on send route", async () => {
      expect(harness.routeNativeElement?.textContent).toBeDefined();

      await component["selectTypeAndNavigate"](SendType.Text);

      const currentUrl = TestBed.inject(Router).url;
      expect(currentUrl).toBe("/send");
      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: SendType.Text,
      });
    });

    it("does not navigate when already on send route (component is reactive)", async () => {
      await harness.navigateByUrl("/send");
      const router = TestBed.inject(Router);
      const navigateSpy = jest.spyOn(router, "navigate");

      await component["selectTypeAndNavigate"](SendType.Text);

      expect(navigateSpy).not.toHaveBeenCalled();
      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: SendType.Text,
      });
    });

    it("navigates when clearing filter from different route", async () => {
      await component["selectTypeAndNavigate"](); // No parameter = clear filter

      const currentUrl = TestBed.inject(Router).url;
      expect(currentUrl).toBe("/send");
      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: null,
      });
    });
  });
});
