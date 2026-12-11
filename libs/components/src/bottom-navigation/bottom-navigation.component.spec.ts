import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { BottomNavigationButton, BottomNavigationComponent } from "./bottom-navigation.component";

describe("BottomNavigationComponent", () => {
  let fixture: ComponentFixture<BottomNavigationComponent>;

  const button = (overrides: Partial<BottomNavigationButton>): BottomNavigationButton => ({
    label: "send",
    page: "/tabs/send",
    icon: {} as BottomNavigationButton["icon"],
    iconActive: {} as BottomNavigationButton["iconActive"],
    ...overrides,
  });

  const render = async (navButton: BottomNavigationButton) => {
    await TestBed.configureTestingModule({
      imports: [BottomNavigationComponent],
      providers: [
        provideRouter([]),
        {
          provide: I18nService,
          useValue: { t: (key: string, ...args: string[]) => [key, ...args].join(":") },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(BottomNavigationComponent);
    fixture.componentRef.setInput("navButtons", [navButton]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  const title = () =>
    (fixture.nativeElement as HTMLElement).querySelector("button")!.getAttribute("aria-label");

  it("names a tab by its label", async () => {
    await render(button({}));

    expect(title()).toBe("send");
  });

  it.each([
    ["a berry of the default color", undefined],
    ["a danger berry", "danger" as const],
  ])("names a tab with %s as having a notification", async (_, berryVariant) => {
    await render(button({ showBerry: true, berryVariant }));

    expect(title()).toBe("labelWithNotification:send");
  });

  it("does not name a tab with a premium berry as having a notification", async () => {
    await render(button({ showBerry: true, berryVariant: "premium" }));

    expect(title()).toBe("send");
    expect((fixture.nativeElement as HTMLElement).querySelector("bit-berry")).not.toBeNull();
  });
});
