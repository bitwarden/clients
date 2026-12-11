import { ElementRef, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { BitTableToolbarComponent, PopoverRef, PopoverService } from "@bitwarden/components";
import { CoachmarkService, CoachmarkStepId } from "@bitwarden/vault";

import {
  SharedFoldersRow,
  VaultPopupTourService,
} from "../../../services/vault-popup-tour.service";

import { VaultFiltersTourComponent } from "./vault-filters-tour.component";

describe("VaultFiltersTourComponent", () => {
  let fixture: ComponentFixture<VaultFiltersTourComponent>;
  let popoverRef: PopoverRef;

  /** The tour's active step, read through the signal so the component's effects track it. */
  const activeStep = signal<CoachmarkStepId | null>(null);
  const coachmarkService = mock<CoachmarkService>({
    isStepActive: (stepId: CoachmarkStepId) => activeStep() === stepId,
  });
  /** The filter the tour picked for its shared folders step. */
  const sharedFoldersRow = signal<SharedFoldersRow | null>("collection");
  /** Whether the tour holds the "More" filter menu open. */
  const filterMenuOpen = signal(false);
  const popoverService = mock<PopoverService>();

  /** Stands in for the toolbar's anchors, which only render in a laid-out chip row. */
  const filterChips = signal(new ElementRef(document.createElement("div")));
  const rows = {
    collection: signal(new ElementRef(document.createElement("div"))),
    folder: signal(new ElementRef(document.createElement("div"))),
  };
  /** The inline chips; `undefined` while a chip is off the row, behind the "More" button. */
  const chips = {
    collection: signal<ElementRef<HTMLElement> | undefined>(undefined),
    folder: signal<ElementRef<HTMLElement> | undefined>(undefined),
  };
  const toolbar = {
    filterChips,
    filterChip: (key: SharedFoldersRow) => chips[key],
    filterRow: (key: SharedFoldersRow) => rows[key],
  } as unknown as BitTableToolbarComponent;

  beforeEach(async () => {
    jest.clearAllMocks();
    activeStep.set(null);
    sharedFoldersRow.set("collection");
    filterMenuOpen.set(false);
    chips.collection.set(undefined);
    popoverRef = new PopoverRef(() => {});
    jest.spyOn(popoverRef, "close");
    popoverService.open.mockReturnValue(popoverRef);

    await TestBed.configureTestingModule({
      imports: [VaultFiltersTourComponent],
      providers: [
        { provide: CoachmarkService, useValue: coachmarkService },
        { provide: VaultPopupTourService, useValue: { sharedFoldersRow, filterMenuOpen } },
        { provide: PopoverService, useValue: popoverService },
        { provide: I18nService, useValue: mock<I18nService>() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(VaultFiltersTourComponent);
    fixture.componentRef.setInput("toolbar", toolbar);
    fixture.detectChanges();
  });

  it("opens nothing while neither filter step is active", () => {
    expect(popoverService.open).not.toHaveBeenCalled();
  });

  it("anchors the filters step to the toolbar's chip row", () => {
    activeStep.set("filters");
    fixture.detectChanges();

    expect(popoverService.open).toHaveBeenCalledWith(
      expect.anything(),
      filterChips,
      expect.objectContaining({ spotlight: true }),
    );
  });

  it("opens the More menu and anchors its Shared folders row when the chip is off the row", () => {
    activeStep.set("sharedFolders");
    fixture.detectChanges();

    expect(filterMenuOpen()).toBe(true);
    expect(popoverService.open).toHaveBeenCalledWith(
      expect.anything(),
      rows.collection,
      expect.objectContaining({ spotlight: true }),
    );
  });

  it("anchors the inline Shared folders chip without opening the More menu when it fits", () => {
    chips.collection.set(new ElementRef(document.createElement("div")));
    activeStep.set("sharedFolders");
    fixture.detectChanges();

    expect(filterMenuOpen()).toBe(false);
    expect(popoverService.open).toHaveBeenCalledWith(
      expect.anything(),
      chips.collection,
      expect.objectContaining({ spotlight: true }),
    );
  });

  it("anchors the My folders row for the shared folders step when the tour picked it", () => {
    sharedFoldersRow.set("folder");
    activeStep.set("sharedFolders");
    fixture.detectChanges();

    expect(popoverService.open).toHaveBeenCalledWith(
      expect.anything(),
      rows.folder,
      expect.objectContaining({ spotlight: true }),
    );
  });

  it("leaves the More menu closed when the tour has no row for the shared folders step", () => {
    sharedFoldersRow.set(null);
    activeStep.set("sharedFolders");
    fixture.detectChanges();

    expect(filterMenuOpen()).toBe(false);
    expect(popoverService.open).not.toHaveBeenCalled();
  });

  it("closes the More menu when the tour leaves the shared folders step", () => {
    activeStep.set("sharedFolders");
    fixture.detectChanges();

    activeStep.set("filters");
    fixture.detectChanges();

    expect(popoverRef.close).toHaveBeenCalled();
    expect(filterMenuOpen()).toBe(false);
    expect(coachmarkService.completeTour).not.toHaveBeenCalled();
  });

  it("ends the tour when the user closes the More menu during the shared folders step", () => {
    activeStep.set("sharedFolders");
    fixture.detectChanges();

    filterMenuOpen.set(false);
    fixture.detectChanges();

    expect(coachmarkService.completeTour).toHaveBeenCalled();
  });
});
