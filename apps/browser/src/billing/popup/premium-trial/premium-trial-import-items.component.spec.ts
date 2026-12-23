import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { BaseButtonDirective } from "@bitwarden/components";

import { PremiumTrialBerry, PremiumTrialBerryService } from "./premium-trial-berry.service";
import { PremiumTrialImportItemsComponent } from "./premium-trial-import-items.component";

describe("PremiumTrialImportItemsComponent", () => {
  let fixture: ComponentFixture<PremiumTrialImportItemsComponent>;
  let visible$: BehaviorSubject<ReadonlySet<PremiumTrialBerry>>;
  let berryService: ReturnType<typeof mock<PremiumTrialBerryService>>;
  let selected: jest.Mock;

  const berry = () => fixture.debugElement.query(By.css('[data-testid="premium-trial-berry"]'));
  const buttonDebug = () =>
    fixture.debugElement.query(By.css('[data-testid="premium-trial-import-items"]'));
  const button = () => buttonDebug().nativeElement as HTMLButtonElement;

  beforeEach(async () => {
    visible$ = new BehaviorSubject<ReadonlySet<PremiumTrialBerry>>(new Set());
    berryService = mock<PremiumTrialBerryService>();
    berryService.visible$.mockReturnValue(visible$);
    berryService.clear.mockResolvedValue(undefined);
    selected = jest.fn();

    await TestBed.configureTestingModule({
      imports: [PremiumTrialImportItemsComponent],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" } as Account) } },
        { provide: I18nService, useValue: mock<I18nService>({ t: (key: string) => key }) },
        { provide: PremiumTrialBerryService, useValue: berryService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumTrialImportItemsComponent);
    fixture.componentInstance.selected.subscribe(selected);
    fixture.detectChanges();
  });

  it("offers Import items as the primary action", () => {
    expect(button().textContent).toContain("importItems");
    expect(buttonDebug().injector.get(BaseButtonDirective).buttonType()).toBe("primary");
  });

  it("tells a screen reader that the importer opens in a new window", () => {
    const hidden = button().querySelector(".tw-sr-only")!;

    expect(hidden.textContent).toBe("popOutNewWindow");
  });

  it("emits selected when the button is selected", () => {
    button().click();

    expect(selected).toHaveBeenCalledTimes(1);
  });

  it("shows the dot only while Import items' dot is due", () => {
    visible$.next(new Set([PremiumTrialBerry.Chip, PremiumTrialBerry.SendTab]));
    fixture.detectChanges();
    expect(berry()).toBeNull();

    visible$.next(new Set([PremiumTrialBerry.ImportItems]));
    fixture.detectChanges();

    expect(berry()).not.toBeNull();
  });

  it("shows the dot pulsing and hidden from screen readers", () => {
    visible$.next(new Set([PremiumTrialBerry.ImportItems]));
    fixture.detectChanges();

    expect(berry().query(By.css("bit-pulse"))).not.toBeNull();
    expect(berry().attributes["aria-hidden"]).toBe("true");
  });

  it("clears nothing when the dot is not showing", () => {
    button().click();

    expect(berryService.clear).not.toHaveBeenCalled();
    expect(selected).toHaveBeenCalledTimes(1);
  });

  it("clears Import items' dot when the button is selected", () => {
    visible$.next(new Set([PremiumTrialBerry.ImportItems]));
    fixture.detectChanges();

    button().click();

    expect(berryService.clear).toHaveBeenCalledWith("user-1", PremiumTrialBerry.ImportItems);
  });

  it("clears the dot before it emits selected", async () => {
    visible$.next(new Set([PremiumTrialBerry.ImportItems]));
    fixture.detectChanges();
    let finishClear = () => {};
    berryService.clear.mockReturnValue(new Promise((resolve) => (finishClear = resolve)));

    button().click();
    expect(selected).not.toHaveBeenCalled();

    finishClear();
    await fixture.whenStable();
    expect(selected).toHaveBeenCalledTimes(1);
  });
});
