import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";

import { PremiumTrialBerryAnchorComponent } from "./premium-trial-berry-anchor.component";
import { PremiumTrialBerry, PremiumTrialBerryService } from "./premium-trial-berry.service";

@Component({
  template: `
    <app-premium-trial-berry-anchor berry="importItems">
      <button type="button">Import items</button>
    </app-premium-trial-berry-anchor>
  `,
  imports: [PremiumTrialBerryAnchorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {}

@Component({
  template: `
    <app-premium-trial-berry-anchor [berry]="null">
      <button type="button">Import items</button>
    </app-premium-trial-berry-anchor>
  `,
  imports: [PremiumTrialBerryAnchorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class NoBerryHostComponent {}

describe("PremiumTrialBerryAnchorComponent", () => {
  let fixture: ComponentFixture<HostComponent | NoBerryHostComponent>;
  let visible$: BehaviorSubject<ReadonlySet<PremiumTrialBerry>>;
  let clear: jest.Mock;

  const berry = () => fixture.debugElement.query(By.css('[data-testid="premium-trial-berry"]'));
  const button = () => fixture.nativeElement.querySelector("button") as HTMLButtonElement;

  async function render(
    account: Account | null = { id: "user-1" } as Account,
    host: typeof HostComponent | typeof NoBerryHostComponent = HostComponent,
  ) {
    await TestBed.configureTestingModule({
      imports: [host],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of(account) } },
        { provide: PremiumTrialBerryService, useValue: { visible$: () => visible$, clear } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(host);
    fixture.detectChanges();
  }

  beforeEach(() => {
    visible$ = new BehaviorSubject<ReadonlySet<PremiumTrialBerry>>(new Set());
    clear = jest.fn().mockResolvedValue(undefined);
  });

  it("only wraps its button when no dot is due", async () => {
    await render();

    expect(button().textContent).toContain("Import items");
    expect(berry()).toBeNull();
  });

  it("shows the dot when its own dot is due", async () => {
    visible$.next(new Set([PremiumTrialBerry.ImportItems]));

    await render();

    expect(berry()).not.toBeNull();
  });

  it("shows the design system's premium berry, pulsing and hidden from screen readers", async () => {
    visible$.next(new Set([PremiumTrialBerry.ImportItems]));

    await render();

    const element: HTMLElement = berry().nativeElement;
    expect(element.tagName.toLowerCase()).toBe("bit-berry");
    expect(element.querySelector("bit-pulse")).not.toBeNull();
    expect(element.getAttribute("aria-hidden")).toBe("true");
  });

  it("does not show another button's dot", async () => {
    visible$.next(new Set([PremiumTrialBerry.SendTab, PremiumTrialBerry.Chip]));

    await render();

    expect(berry()).toBeNull();
  });

  it("clears the dot the first time the button is selected", async () => {
    visible$.next(new Set([PremiumTrialBerry.ImportItems]));
    await render();

    button().click();
    await fixture.whenStable();

    expect(clear).toHaveBeenCalledWith("user-1", PremiumTrialBerry.ImportItems);
  });

  it("writes nothing when a button without a dot is selected", async () => {
    await render();

    button().click();
    await fixture.whenStable();

    expect(clear).not.toHaveBeenCalled();
  });

  it("shows no dot and clears nothing when the button carries none", async () => {
    visible$.next(new Set(Object.values(PremiumTrialBerry)));
    await render({ id: "user-1" } as Account, NoBerryHostComponent);

    button().click();
    await fixture.whenStable();

    expect(berry()).toBeNull();
    expect(clear).not.toHaveBeenCalled();
  });

  it("shows nothing when there is no active account", async () => {
    visible$.next(new Set([PremiumTrialBerry.ImportItems]));

    await render(null);

    expect(berry()).toBeNull();
  });
});
