import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";

import { BitSvg } from "@bitwarden/assets/svg";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { BerryComponent, BerryVariant } from "../berry";

import { BottomNavItemComponent } from "./bottom-nav-item.component";

@Component({
  template: `
    <bit-bottom-nav-item route="/send" [icon]="icon" [iconActive]="icon">
      @if (berry(); as variant) {
        <bit-berry type="status" [variant]="variant"></bit-berry>
      }
      Send
    </bit-bottom-nav-item>
  `,
  imports: [BottomNavItemComponent, BerryComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {
  protected readonly icon = {} as BitSvg;
  readonly berry = signal<BerryVariant | null>(null);
}

describe("BottomNavItemComponent", () => {
  let fixture: ComponentFixture<HostComponent>;

  const title = () =>
    (fixture.nativeElement as HTMLElement).querySelector("button")!.getAttribute("aria-label");

  const render = async (berry: BerryVariant | null) => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideRouter([]),
        {
          provide: I18nService,
          useValue: { t: (key: string, ...args: string[]) => [key, ...args].join(":") },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.berry.set(berry);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it("names a tab by its label", async () => {
    await render(null);

    expect(title()).toBe("Send");
  });

  it("names a tab with a danger berry as having a notification", async () => {
    await render("danger");

    expect(title()).toBe("labelWithNotification:Send");
  });

  it("does not name a tab with a premium berry as having a notification", async () => {
    await render("premium");

    expect(title()).toBe("Send");
    expect((fixture.nativeElement as HTMLElement).querySelector("bit-berry")).not.toBeNull();
  });
});
