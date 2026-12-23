import { ChangeDetectionStrategy, Component, CUSTOM_ELEMENTS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { CipherId } from "@bitwarden/common/types/guid";

import {
  PremiumTrialBerry,
  PremiumTrialBerryService,
  PremiumTrialItemMenuDots,
} from "./premium-trial-berry.service";
import { PremiumTrialItemMenuAnchors } from "./premium-trial-item-menu-anchors.service";
import {
  OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE,
  PremiumTrialMenuBerryComponent,
} from "./premium-trial-menu-berry.component";

const { ShareViaLinkMoreOptions, ArchiveMoreOptions, AttachmentsEdit } = PremiumTrialBerry;
const pointedItem = "item-1" as CipherId;

@Component({
  template: `
    <button type="button" data-testid="pointed">
      <app-premium-trial-menu-berry place="moreOptions" itemId="item-1" />
    </button>
    <button type="button" data-testid="other">
      <app-premium-trial-menu-berry place="moreOptions" itemId="item-2" />
    </button>
    <button type="button" data-testid="pointed-second-row">
      <app-premium-trial-menu-berry place="moreOptions" itemId="item-1" />
    </button>
    <button type="button" data-testid="edit">
      <app-premium-trial-menu-berry place="edit" />
    </button>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PremiumTrialMenuBerryComponent],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
class HostComponent {}

describe("PremiumTrialMenuBerryComponent", () => {
  let fixture: ComponentFixture<HostComponent>;
  let dots$: BehaviorSubject<PremiumTrialItemMenuDots>;
  let premiumTrialBerryService: MockProxy<PremiumTrialBerryService>;
  let anchors: PremiumTrialItemMenuAnchors;

  const dots = (due: PremiumTrialBerry[]): PremiumTrialItemMenuDots => ({
    due: new Set(due),
    pointed: { shareViaLink: pointedItem, archive: pointedItem },
  });
  const button = (testId: string): HTMLElement =>
    fixture.debugElement.query(By.css(`[data-testid="${testId}"]`)).nativeElement;
  const berryIn = (testId: string) =>
    fixture.debugElement.query(By.css(`[data-testid="${testId}"] bit-berry`));

  async function render() {
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    dots$ = new BehaviorSubject(dots([ShareViaLinkMoreOptions]));
    premiumTrialBerryService = mock<PremiumTrialBerryService>();
    premiumTrialBerryService.itemMenuDots$.mockReturnValue(dots$);
    premiumTrialBerryService.clear.mockResolvedValue();
    anchors = new PremiumTrialItemMenuAnchors();
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" } as Account) } },
        { provide: PremiumTrialItemMenuAnchors, useValue: anchors },
        { provide: OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE, useValue: premiumTrialBerryService },
      ],
    });
  });

  it('shows the dot on the "..." of the item a coach mark pointed at, and not on other items', async () => {
    await render();

    expect(berryIn("pointed")).not.toBeNull();
    expect(berryIn("other")).toBeNull();
  });

  it('shows the dot only on the pointed item\'s topmost "..." button when the item has two rows', async () => {
    await render();

    expect(berryIn("pointed")).not.toBeNull();
    expect(berryIn("pointed-second-row")).toBeNull();
  });

  it("moves the dot to the pointed item's other row when its topmost row leaves the screen", async () => {
    await render();

    anchors.register(pointedItem, button("pointed"))();
    fixture.detectChanges();

    expect(berryIn("pointed-second-row")).not.toBeNull();
  });

  it('shows no "..." dot while none of the item\'s dots is due', async () => {
    dots$.next(dots([AttachmentsEdit]));

    await render();

    expect(berryIn("pointed")).toBeNull();
  });

  it("shows the Edit dot in any item's menu while it is due", async () => {
    dots$.next(dots([AttachmentsEdit]));

    await render();

    expect(berryIn("edit")).not.toBeNull();
  });

  it("shows no Edit dot while it is not due", async () => {
    await render();

    expect(berryIn("edit")).toBeNull();
  });

  it('pulses on the "..." button and not on Edit', async () => {
    dots$.next(dots([ShareViaLinkMoreOptions, AttachmentsEdit]));

    await render();

    expect(berryIn("pointed").componentInstance.pulse()).toBe(true);
    expect(berryIn("edit").componentInstance.pulse()).toBe(false);
  });

  it("is hidden from screen readers", async () => {
    await render();

    expect(berryIn("pointed").nativeElement.getAttribute("aria-hidden")).toBe("true");
  });

  it("shows no dot where the trial's dots are not provided", async () => {
    TestBed.overrideProvider(OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE, { useValue: null });

    await render();

    expect(berryIn("pointed")).toBeNull();
  });

  it("clears the dots that are showing the first time its button is selected", async () => {
    dots$.next(dots([ShareViaLinkMoreOptions, ArchiveMoreOptions]));
    await render();

    button("pointed").click();
    // Each dot is cleared after the one before it has been written.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(premiumTrialBerryService.clear.mock.calls).toEqual([
      ["user-1", ShareViaLinkMoreOptions],
      ["user-1", ArchiveMoreOptions],
    ]);
  });

  it("clears nothing when its button carries no dot", async () => {
    await render();

    button("other").click();
    await fixture.whenStable();

    expect(premiumTrialBerryService.clear).not.toHaveBeenCalled();
  });

  it("clears nothing from the pointed item's row that does not show the dot", async () => {
    await render();

    button("pointed-second-row").click();
    await fixture.whenStable();

    expect(premiumTrialBerryService.clear).not.toHaveBeenCalled();
  });

  it("clears the Edit dot when Edit is selected", async () => {
    dots$.next(dots([AttachmentsEdit]));
    await render();

    button("edit").click();
    await fixture.whenStable();

    expect(premiumTrialBerryService.clear).toHaveBeenCalledWith("user-1", AttachmentsEdit);
  });

  it('gives each item\'s "..." button to coach marks, while it is on screen', async () => {
    await render();

    expect(anchors.button(pointedItem)()).toBe(button("pointed"));

    fixture.destroy();

    expect(anchors.button(pointedItem)()).toBeUndefined();
  });
});
