import { computed, ElementRef, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, NEVER, switchMap } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { BitTableToolbarComponent, PopoverRef, PopoverService } from "@bitwarden/components";
import { CoachmarkService, CoachmarkStepId } from "@bitwarden/vault";

import {
  SharedFoldersRow,
  VaultPopupTourService,
} from "../../../services/vault-popup-tour.service";
import { VaultQuickFilterSettingsService } from "../../../services/vault-quick-filter-settings.service";

import { VaultFiltersTourComponent } from "./vault-filters-tour.component";

describe("VaultFiltersTourComponent", () => {
  let fixture: ComponentFixture<VaultFiltersTourComponent>;
  let popoverRef: PopoverRef;

  /** The tour's active step, read through the signal so the component's effects track it. */
  const activeStep = signal<CoachmarkStepId | null>(null);
  const coachmarkService = mock<CoachmarkService>({
    isStepActive: (stepId: CoachmarkStepId) => activeStep() === stepId,
  });
  const sharedFoldersRow = signal<SharedFoldersRow | null>("collection");
  const storedExpanded = signal(true);
  const filterRowHeldOpen = signal(false);
  const filtersExpanded = computed(() => storedExpanded() || filterRowHeldOpen());
  const filterDialogOpen = signal(false);
  const quickFiltersEnabled$ = new BehaviorSubject<boolean>(false);
  /** While `false`, the flag and setting have not resolved: `enabled$` has not emitted. */
  const settingsResolved$ = new BehaviorSubject<boolean>(true);
  const popoverService = mock<PopoverService>();

  /** Stands in for the toolbar's anchors, which only render in a laid-out toolbar. */
  const filterButton = signal(new ElementRef(document.createElement("button")));
  const rows = {
    collection: signal(new ElementRef(document.createElement("div"))),
    folder: signal(new ElementRef(document.createElement("div"))),
  };
  const toolbar = {
    filterButton,
    filtersExpanded,
    filterRow: (key: SharedFoldersRow) => rows[key],
  } as unknown as BitTableToolbarComponent;

  beforeEach(async () => {
    jest.clearAllMocks();
    activeStep.set(null);
    sharedFoldersRow.set("collection");
    storedExpanded.set(true);
    filterRowHeldOpen.set(false);
    filterDialogOpen.set(false);
    quickFiltersEnabled$.next(true);
    settingsResolved$.next(true);
    popoverRef = new PopoverRef(() => {});
    jest.spyOn(popoverRef, "close");
    popoverService.open.mockReturnValue(popoverRef);

    await TestBed.configureTestingModule({
      imports: [VaultFiltersTourComponent],
      providers: [
        { provide: CoachmarkService, useValue: coachmarkService },
        {
          provide: VaultPopupTourService,
          useValue: { sharedFoldersRow, filterDialogOpen, filterRowHeldOpen },
        },
        {
          provide: VaultQuickFilterSettingsService,
          useValue: {
            enabled$: settingsResolved$.pipe(
              switchMap((resolved) => (resolved ? quickFiltersEnabled$ : NEVER)),
            ),
          },
        },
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

  it("anchors the filters step to the toolbar's filter button", () => {
    activeStep.set("filters");
    fixture.detectChanges();

    expect(popoverService.open).toHaveBeenCalledWith(
      expect.anything(),
      filterButton,
      expect.objectContaining({ spotlight: true }),
    );
  });

  describe("before the flag and setting have resolved", () => {
    let pendingFixture: ComponentFixture<VaultFiltersTourComponent>;

    beforeEach(() => {
      settingsResolved$.next(false);
      pendingFixture = TestBed.createComponent(VaultFiltersTourComponent);
      pendingFixture.componentRef.setInput("toolbar", toolbar);
    });

    it("does not open the filter dialog for the shared folders step, as it would for the legacy layout", () => {
      activeStep.set("sharedFolders");
      pendingFixture.detectChanges();

      expect(filterDialogOpen()).toBe(false);
      expect(popoverService.open).not.toHaveBeenCalled();
    });

    it("does not hold the filter row open", () => {
      storedExpanded.set(false);
      activeStep.set("sharedFolders");
      pendingFixture.detectChanges();

      expect(filterRowHeldOpen()).toBe(false);
    });

    it("anchors the step once the layout is known", () => {
      activeStep.set("sharedFolders");
      pendingFixture.detectChanges();

      settingsResolved$.next(true);
      pendingFixture.detectChanges();

      expect(popoverService.open).toHaveBeenCalledWith(
        expect.anything(),
        rows.collection,
        expect.objectContaining({ spotlight: true }),
      );
      expect(filterDialogOpen()).toBe(false);
    });
  });

  describe("with the labeled filter row", () => {
    it("anchors the Shared folder button for the shared folders step", () => {
      activeStep.set("sharedFolders");
      fixture.detectChanges();

      expect(popoverService.open).toHaveBeenCalledWith(
        expect.anything(),
        rows.collection,
        expect.objectContaining({ spotlight: true }),
      );
    });

    it("anchors the Folder button for the shared folders step when the tour picked it", () => {
      sharedFoldersRow.set("folder");
      activeStep.set("sharedFolders");
      fixture.detectChanges();

      expect(popoverService.open).toHaveBeenCalledWith(
        expect.anything(),
        rows.folder,
        expect.objectContaining({ spotlight: true }),
      );
    });

    it("opens a collapsed filter row first, so the anchored button is visible", () => {
      storedExpanded.set(false);
      activeStep.set("sharedFolders");
      fixture.detectChanges();

      expect(filtersExpanded()).toBe(true);
      expect(storedExpanded()).toBe(false);
      expect(popoverService.open).toHaveBeenCalledTimes(1);
    });

    it("leaves an open filter row as it is", () => {
      activeStep.set("sharedFolders");
      fixture.detectChanges();

      expect(filtersExpanded()).toBe(true);
    });

    it("does not open the filter row for the filters step, which anchors to the toggle", () => {
      storedExpanded.set(false);
      activeStep.set("filters");
      fixture.detectChanges();

      expect(filtersExpanded()).toBe(false);
      expect(popoverService.open).toHaveBeenCalledTimes(1);
    });

    it("opens nothing when the tour has no row for the shared folders step", () => {
      sharedFoldersRow.set(null);
      activeStep.set("sharedFolders");
      fixture.detectChanges();

      expect(popoverService.open).not.toHaveBeenCalled();
    });

    it("closes the popover when the tour leaves the shared folders step, without ending the tour", () => {
      activeStep.set("sharedFolders");
      fixture.detectChanges();

      activeStep.set("filters");
      fixture.detectChanges();

      expect(popoverRef.close).toHaveBeenCalled();
      expect(coachmarkService.completeTour).not.toHaveBeenCalled();
    });

    it("keeps the tour going when the user collapses the filter row mid-step", () => {
      activeStep.set("sharedFolders");
      fixture.detectChanges();

      storedExpanded.set(false);
      fixture.detectChanges();

      expect(coachmarkService.completeTour).not.toHaveBeenCalled();
    });

    it("leaves the stored open or collapsed choice unchanged after the tour", () => {
      storedExpanded.set(false);
      activeStep.set("sharedFolders");
      fixture.detectChanges();
      expect(filterRowHeldOpen()).toBe(true);

      activeStep.set(null);
      fixture.detectChanges();

      expect(storedExpanded()).toBe(false);
      expect(filterRowHeldOpen()).toBe(false);
      expect(filtersExpanded()).toBe(false);
    });
  });

  describe("with the filter dialog", () => {
    beforeEach(() => {
      quickFiltersEnabled$.next(false);
      fixture.detectChanges();
    });

    it("opens the filter dialog and anchors the Shared folders row for the shared folders step", () => {
      activeStep.set("sharedFolders");
      fixture.detectChanges();

      expect(filterDialogOpen()).toBe(true);
      expect(filterRowHeldOpen()).toBe(false);
      expect(popoverService.open).toHaveBeenCalledWith(
        expect.anything(),
        rows.collection,
        expect.anything(),
      );
    });

    it("leaves the filter dialog closed when the tour has no row for the shared folders step", () => {
      sharedFoldersRow.set(null);
      activeStep.set("sharedFolders");
      fixture.detectChanges();

      expect(filterDialogOpen()).toBe(false);
      expect(popoverService.open).not.toHaveBeenCalled();
    });

    it("closes the filter dialog when the tour leaves the shared folders step", () => {
      activeStep.set("sharedFolders");
      fixture.detectChanges();

      activeStep.set(null);
      fixture.detectChanges();

      expect(popoverRef.close).toHaveBeenCalled();
      expect(filterDialogOpen()).toBe(false);
      expect(coachmarkService.completeTour).not.toHaveBeenCalled();
    });

    it("ends the tour when the user closes the filter dialog during the shared folders step", () => {
      activeStep.set("sharedFolders");
      fixture.detectChanges();

      filterDialogOpen.set(false);
      fixture.detectChanges();

      expect(coachmarkService.completeTour).toHaveBeenCalled();
    });
  });
});
