import { ChangeDetectionStrategy, Component, NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { Observable, of, Subject } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { VaultTimeoutNoticeService } from "../../../services/vault-timeout-notice.service";

import { ImportShellBrowserComponent } from "./import-shell-browser.component";

@Component({
  selector: "popup-page",
  template: "<ng-content></ng-content>",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class PopupPageStubComponent {}

@Component({ selector: "bit-svg", template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class SvgStubComponent {}

@Component({
  selector: "importer-shell-progress",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class ImportShellProgressStubComponent {}

@Component({
  selector: "router-outlet",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class RouterOutletStubComponent {}

const stubbedTemplate = {
  set: {
    imports: [
      PopupPageStubComponent,
      SvgStubComponent,
      TypographyModule,
      I18nPipe,
      ImportShellProgressStubComponent,
      RouterOutletStubComponent,
    ],
    schemas: [NO_ERRORS_SCHEMA],
  },
};

describe("ImportShellBrowserComponent", () => {
  let fixture: ComponentFixture<ImportShellBrowserComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ImportShellBrowserComponent],
      providers: [
        { provide: I18nService, useValue: mock<I18nService>({ t: (key: string) => key }) },
      ],
    })
      .overrideComponent(ImportShellBrowserComponent, stubbedTemplate)
      .compileComponents();

    fixture = TestBed.createComponent(ImportShellBrowserComponent);
    fixture.detectChanges();
  });

  it("renders the logo, the shared step progress, and a router outlet for its children", () => {
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector("bit-svg")).toBeTruthy();
    expect(element.querySelector("importer-shell-progress")).toBeTruthy();
    expect(element.querySelector("router-outlet")).toBeTruthy();
  });
});

describe("ImportShellBrowserComponent import marker", () => {
  const userId = "user-1" as UserId;
  const flush = () => new Promise(process.nextTick);

  let notice: MockProxy<VaultTimeoutNoticeService>;
  let settings: MockProxy<VaultTimeoutSettingsService>;
  let fixture: ComponentFixture<ImportShellBrowserComponent>;

  const create = async (activeAccount$: Observable<Account | null>) => {
    notice = mock<VaultTimeoutNoticeService>();
    notice.importOpened.mockResolvedValue();
    notice.importClosed.mockResolvedValue();
    settings = mock<VaultTimeoutSettingsService>();
    settings.getVaultTimeoutByUserId$.mockReturnValue(of(0));
    settings.vaultTimeoutSuppressedUntil$.mockReturnValue(of(null));
    settings.suppressVaultTimeout.mockResolvedValue();
    settings.clearVaultTimeoutSuppression.mockResolvedValue();

    await TestBed.configureTestingModule({
      imports: [ImportShellBrowserComponent],
      providers: [
        { provide: I18nService, useValue: mock<I18nService>({ t: (key: string) => key }) },
        { provide: VaultTimeoutNoticeService, useValue: notice },
        { provide: AccountService, useValue: { activeAccount$ } },
        { provide: VaultTimeoutSettingsService, useValue: settings },
      ],
    })
      .overrideComponent(ImportShellBrowserComponent, stubbedTemplate)
      .compileComponents();

    fixture = TestBed.createComponent(ImportShellBrowserComponent);
    fixture.detectChanges();
    await flush();
  };

  afterEach(() => {
    window.history.pushState({}, "", "/");
  });

  describe("in an import tab", () => {
    beforeEach(() => {
      window.history.pushState({}, "", "/?uilocation=tab");
    });

    it("marks the import open for the active user", async () => {
      await create(of({ id: userId } as Account));

      expect(notice.importOpened).toHaveBeenCalledWith(userId);
    });

    it("clears the marker for that user when the shell closes", async () => {
      await create(of({ id: userId } as Account));

      fixture.destroy();

      expect(notice.importClosed).toHaveBeenCalledWith(userId);
    });

    it("suppresses the timeout for the active user while a file picker is open", async () => {
      await create(of({ id: userId } as Account));
      const fileInput = document.createElement("input");
      fileInput.type = "file";
      document.body.appendChild(fileInput);

      fileInput.dispatchEvent(new Event("click", { bubbles: true }));
      await flush();

      expect(settings.suppressVaultTimeout).toHaveBeenCalledWith(expect.any(Number), userId);
      fileInput.remove();
    });

    it("stops watching for file pickers when the shell closes", async () => {
      await create(of({ id: userId } as Account));
      const fileInput = document.createElement("input");
      fileInput.type = "file";
      document.body.appendChild(fileInput);

      fixture.destroy();
      fileInput.dispatchEvent(new Event("click", { bubbles: true }));
      await flush();

      expect(settings.suppressVaultTimeout).not.toHaveBeenCalled();
      fileInput.remove();
    });

    it("marks nothing when no account is active", async () => {
      await create(of(null));

      expect(notice.importOpened).not.toHaveBeenCalled();
    });

    it("does not mark an import that closed before the account resolved", async () => {
      const activeAccount$ = new Subject<Account | null>();
      await create(activeAccount$);

      fixture.destroy();
      activeAccount$.next({ id: userId } as Account);
      await flush();

      expect(notice.importOpened).not.toHaveBeenCalled();
      expect(notice.importClosed).not.toHaveBeenCalled();
    });
  });

  it("marks nothing outside an import tab", async () => {
    await create(of({ id: userId } as Account));
    fixture.destroy();

    expect(notice.importOpened).not.toHaveBeenCalled();
    expect(notice.importClosed).not.toHaveBeenCalled();
  });
});
