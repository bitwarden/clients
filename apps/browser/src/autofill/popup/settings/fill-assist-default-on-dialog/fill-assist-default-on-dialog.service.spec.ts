import { TestBed } from "@angular/core/testing";
import { Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom, NEVER, of, Subject } from "rxjs";

import { NudgesService, NudgeType } from "@bitwarden/angular/vault";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DialogService } from "@bitwarden/components";
import { UserMigrationInfo, VaultItemsTransferService } from "@bitwarden/vault";

import {
  FillAssistDefaultOnDialogComponent,
  FillAssistDefaultOnDialogResult,
  FillAssistDefaultOnDialogResultType,
} from "./fill-assist-default-on-dialog.component";
import { FillAssistDefaultOnDialogService } from "./fill-assist-default-on-dialog.service";

describe("FillAssistDefaultOnDialogService", () => {
  let service: FillAssistDefaultOnDialogService;
  let domainSettingsService: MockProxy<DomainSettingsService>;
  let vaultItemsTransferService: MockProxy<VaultItemsTransferService>;
  let nudgesService: MockProxy<NudgesService>;
  let dialogService: MockProxy<DialogService>;
  let router: MockProxy<Router>;
  let shouldShow$: Subject<void>;
  let openSpy: jest.SpyInstance;

  const userId = "user-1" as UserId;

  const migrationNotRequired: UserMigrationInfo = { requiresMigration: false };

  const setDefaults = () => {
    vaultItemsTransferService.transferInProgress$ = of(false);
    vaultItemsTransferService.userMigrationInfo$.mockReturnValue(of(migrationNotRequired));
    nudgesService.showNudgeSpotlight$.mockReturnValue(of(false));
    domainSettingsService.markDefaultOnNotificationShown.mockResolvedValue(true);
  };

  const stubDialogClosed = (result: FillAssistDefaultOnDialogResultType | undefined) => {
    openSpy.mockReturnValue({ closed: of(result) } as unknown as DialogRef<
      FillAssistDefaultOnDialogResultType,
      unknown
    >);
  };

  beforeEach(async () => {
    domainSettingsService = mock<DomainSettingsService>();
    vaultItemsTransferService = mock<VaultItemsTransferService>();
    nudgesService = mock<NudgesService>();
    dialogService = mock<DialogService>();
    router = mock<Router>();

    shouldShow$ = new Subject<void>();
    Object.defineProperty(domainSettingsService, "defaultOnNotificationShouldShow$", {
      value: shouldShow$.asObservable(),
      configurable: true,
    });

    await TestBed.configureTestingModule({
      providers: [
        FillAssistDefaultOnDialogService,
        { provide: DomainSettingsService, useValue: domainSettingsService },
        { provide: VaultItemsTransferService, useValue: vaultItemsTransferService },
        { provide: NudgesService, useValue: nudgesService },
        { provide: DialogService, useValue: dialogService },
        { provide: Router, useValue: router },
      ],
    }).compileComponents();

    service = TestBed.inject(FillAssistDefaultOnDialogService);

    openSpy = jest.spyOn(FillAssistDefaultOnDialogComponent, "open");
    setDefaults();
    stubDialogClosed(FillAssistDefaultOnDialogResult.Dismissed);
  });

  afterEach(() => {
    openSpy.mockRestore();
    jest.clearAllMocks();
  });

  describe("conditionallyOpen$", () => {
    it("does not open the dialog if the gate never fires", async () => {
      Object.defineProperty(domainSettingsService, "defaultOnNotificationShouldShow$", {
        value: NEVER,
        configurable: true,
      });
      service = TestBed.inject(FillAssistDefaultOnDialogService);

      const subscription = service.conditionallyOpen$(userId).subscribe();
      await Promise.resolve();

      expect(domainSettingsService.markDefaultOnNotificationShown).not.toHaveBeenCalled();
      expect(openSpy).not.toHaveBeenCalled();

      subscription.unsubscribe();
    });

    it("defers when a transfer is in progress", async () => {
      vaultItemsTransferService.transferInProgress$ = of(true);

      const pending = firstValueFrom(service.conditionallyOpen$(userId));
      shouldShow$.next();
      await pending;

      expect(domainSettingsService.markDefaultOnNotificationShown).not.toHaveBeenCalled();
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("defers when the user has a pending organization data-ownership migration", async () => {
      vaultItemsTransferService.userMigrationInfo$.mockReturnValue(
        of({ requiresMigration: true } as UserMigrationInfo),
      );

      const pending = firstValueFrom(service.conditionallyOpen$(userId));
      shouldShow$.next();
      await pending;

      expect(domainSettingsService.markDefaultOnNotificationShown).not.toHaveBeenCalled();
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("defers when the VFO1 new-experience nudge is still pending", async () => {
      nudgesService.showNudgeSpotlight$.mockImplementation((nudge: NudgeType) =>
        nudge === NudgeType.Vfo1NewExperience ? of(true) : of(false),
      );

      const pending = firstValueFrom(service.conditionallyOpen$(userId));
      shouldShow$.next();
      await pending;

      expect(domainSettingsService.markDefaultOnNotificationShown).not.toHaveBeenCalled();
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("does not open the dialog if another consumer won the mark-shown race", async () => {
      domainSettingsService.markDefaultOnNotificationShown.mockResolvedValue(false);

      const pending = firstValueFrom(service.conditionallyOpen$(userId));
      shouldShow$.next();
      await pending;

      expect(domainSettingsService.markDefaultOnNotificationShown).toHaveBeenCalledTimes(1);
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("opens the dialog when the gate fires with no deferrals and this caller wins the mark-shown race", async () => {
      const pending = firstValueFrom(service.conditionallyOpen$(userId));
      shouldShow$.next();
      await pending;

      expect(domainSettingsService.markDefaultOnNotificationShown).toHaveBeenCalledTimes(1);
      expect(openSpy).toHaveBeenCalledWith(dialogService);
    });

    it("navigates to the autofill settings page when the user chooses Go to Settings", async () => {
      stubDialogClosed(FillAssistDefaultOnDialogResult.GoToSettings);

      const pending = firstValueFrom(service.conditionallyOpen$(userId));
      shouldShow$.next();
      await pending;

      expect(router.navigate).toHaveBeenCalledWith(["/autofill"], {
        queryParams: { focus: "fill-assist" },
      });
    });

    it("does not navigate when the dialog is closed via escape or backdrop", async () => {
      stubDialogClosed(undefined);

      const pending = firstValueFrom(service.conditionallyOpen$(userId));
      shouldShow$.next();
      await pending;

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("does not navigate when the dialog is dismissed", async () => {
      stubDialogClosed(FillAssistDefaultOnDialogResult.Dismissed);

      const pending = firstValueFrom(service.conditionallyOpen$(userId));
      shouldShow$.next();
      await pending;

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("subscribes to each dependency with the active user id", async () => {
      const pending = firstValueFrom(service.conditionallyOpen$(userId));
      shouldShow$.next();
      await pending;

      expect(vaultItemsTransferService.userMigrationInfo$).toHaveBeenCalledWith(userId);
      expect(nudgesService.showNudgeSpotlight$).toHaveBeenCalledWith(
        NudgeType.Vfo1NewExperience,
        userId,
      );
    });
  });
});
