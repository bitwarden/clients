import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { PremiumTrialBerry, PremiumTrialBerryService } from "./premium-trial-berry.service";
import { PremiumTrialImportItemsComponent } from "./premium-trial-import-items.component";

describe("PremiumTrialImportItemsComponent", () => {
  let fixture: ComponentFixture<PremiumTrialImportItemsComponent>;
  let visible$: BehaviorSubject<ReadonlySet<PremiumTrialBerry>>;
  let clear: jest.Mock;
  let selected: jest.Mock;

  const berry = () => fixture.debugElement.query(By.css('[data-testid="premium-trial-berry"]'));
  const button = () =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="premium-trial-import-items"]',
    )!;

  beforeEach(async () => {
    visible$ = new BehaviorSubject<ReadonlySet<PremiumTrialBerry>>(new Set());
    clear = jest.fn().mockResolvedValue(undefined);
    selected = jest.fn();

    await TestBed.configureTestingModule({
      imports: [PremiumTrialImportItemsComponent],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" } as Account) } },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: PremiumTrialBerryService, useValue: { visible$: () => visible$, clear } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumTrialImportItemsComponent);
    fixture.componentInstance.selected.subscribe(selected);
    fixture.detectChanges();
  });

  it("offers Import items", () => {
    expect(button().textContent).toContain("importItems");
  });

  it("tells a screen reader that the importer opens in a new window", () => {
    const hidden = button().querySelector(".tw-sr-only")!;

    expect(hidden.textContent).toBe("popOutNewWindow");
  });

  it("tells the page when the button is selected", () => {
    button().click();

    expect(selected).toHaveBeenCalledTimes(1);
  });

  it("carries the Import items dot, and no other", () => {
    visible$.next(new Set([PremiumTrialBerry.Chip, PremiumTrialBerry.CreateSend]));
    fixture.detectChanges();
    expect(berry()).toBeNull();

    visible$.next(new Set([PremiumTrialBerry.ImportItems]));
    fixture.detectChanges();

    expect(berry()).not.toBeNull();
  });

  it("clears the Import items dot when the button is selected", () => {
    visible$.next(new Set([PremiumTrialBerry.ImportItems]));
    fixture.detectChanges();

    button().click();

    expect(clear).toHaveBeenCalledWith("user-1", PremiumTrialBerry.ImportItems);
  });
});
