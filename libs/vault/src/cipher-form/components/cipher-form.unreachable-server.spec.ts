import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { TaskService } from "@bitwarden/common/vault/tasks";
import { BitSubmitDirective, ToastService } from "@bitwarden/components";

import { CipherFormConfig } from "../abstractions/cipher-form-config.service";
import { CipherFormService } from "../abstractions/cipher-form.service";
import { CipherFormCacheService } from "../services/default-cipher-form-cache.service";
import { DefaultCipherFormService } from "../services/default-cipher-form.service";

import { CipherFormComponent } from "./cipher-form.component";

/**
 * A server behind a VPN. While disconnected, requests hang and complete once the connection is back
 * unless they were aborted. While unresolvable, they fail immediately.
 */
class FakeServer {
  savedItems: string[] = [];
  private connected = true;
  private resolvable = true;
  private pending = new Set<() => void>();

  disconnect() {
    this.connected = false;
  }

  /** The host name no longer resolves, as when the VPN also provides DNS. */
  stopResolving() {
    this.resolvable = false;
  }

  reconnect() {
    this.connected = true;
    this.resolvable = true;
    this.pending.forEach((complete) => complete());
    this.pending.clear();
  }

  request<T>(handle: () => T, signal?: AbortSignal): Promise<T> {
    if (!this.resolvable) {
      return Promise.reject(new TypeError("Failed to fetch"));
    }
    return new Promise((resolve, reject) => {
      const complete = () => resolve(handle());
      if (this.connected) {
        complete();
        return;
      }
      this.pending.add(complete);
      signal?.addEventListener("abort", () => {
        this.pending.delete(complete);
        reject(new Error("aborted"));
      });
    });
  }
}

/** Covers the form and the save service together, as the bugs here are in how they interact. */
describe("CipherFormComponent with an unreachable server", () => {
  let server: FakeServer;
  const showToast = jest.fn();
  const originalRequest = global.Request;

  const flush = () => new Promise((resolve) => setTimeout(resolve));

  const openForm = async (name: string) => {
    const fixture = TestBed.createComponent(CipherFormComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.config = {
      mode: "add",
      cipherType: CipherType.SecureNote,
      admin: false,
      organizationDataOwnershipDisabled: true,
    } as CipherFormConfig;
    const cipher = new CipherView();
    cipher.name = name;
    component["updatedCipherView"] = cipher;
    return fixture;
  };

  const formElement = (fixture: ComponentFixture<CipherFormComponent>) =>
    fixture.debugElement.query(By.directive(BitSubmitDirective));

  const clickSave = (fixture: ComponentFixture<CipherFormComponent>) =>
    formElement(fixture).nativeElement.dispatchEvent(new Event("submit"));

  const saveLoading = (fixture: ComponentFixture<CipherFormComponent>) =>
    formElement(fixture).injector.get(BitSubmitDirective).loading;

  /** Cancelling closes the dialog, or returns it to view mode. Both destroy the form. */
  const clickCancel = (fixture: ComponentFixture<CipherFormComponent>) => fixture.destroy();

  beforeAll(() => {
    // jsdom does not implement Request
    global.Request = jest.fn((url: string, init: RequestInit) => ({
      url,
      ...init,
    })) as unknown as typeof Request;
  });

  afterAll(() => {
    global.Request = originalRequest;
  });

  beforeEach(async () => {
    server = new FakeServer();
    showToast.mockReset();

    const apiService = mock<ApiService>();
    apiService.nativeFetch.mockImplementation((request) =>
      server.request(() => ({}) as Response, request.signal),
    );

    const cipherService = mock<CipherService>();
    // Like the SDK, offers no way to abort the write
    cipherService.createWithServer.mockImplementation((cipher) =>
      server.request(() => {
        server.savedItems.push(cipher.name);
        return cipher;
      }),
    );

    const environmentService = mock<EnvironmentService>();
    environmentService.getEnvironment$.mockReturnValue(
      of({
        getApiUrl: () => "https://vault.example.com/api",
        hasBaseUrl: () => true,
      } as Environment),
    );

    const cipherArchiveService = mock<CipherArchiveService>();
    cipherArchiveService.userCanArchive$.mockReturnValue(of(true));

    await TestBed.configureTestingModule({
      imports: [CipherFormComponent],
      providers: [
        { provide: CipherFormService, useClass: DefaultCipherFormService },
        { provide: ApiService, useValue: apiService },
        { provide: CipherService, useValue: cipherService },
        { provide: EnvironmentService, useValue: environmentService },
        { provide: CipherArchiveService, useValue: cipherArchiveService },
        {
          provide: AccountService,
          useValue: { activeAccount$: of({ id: "user-1" as UserId } as Account) },
        },
        { provide: TaskService, useValue: mock<TaskService>() },
        { provide: RevealedCipherService, useValue: mock<RevealedCipherService>() },
        { provide: ConfigService, useValue: mock<ConfigService>() },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: ValidationService, useValue: mock<ValidationService>() },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: ToastService, useValue: { showToast } },
      ],
    })
      .overrideComponent(CipherFormComponent, {
        remove: { providers: [{ provide: CipherFormCacheService }] },
        add: {
          providers: [
            { provide: CipherFormCacheService, useValue: mock<CipherFormCacheService>() },
          ],
        },
      })
      .compileComponents();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("does not save a cancelled item when the connection comes back", async () => {
    server.disconnect();
    const form = await openForm("My item");
    clickSave(form);
    await flush();
    expect(saveLoading(form)).toBe(true);

    clickCancel(form);
    await flush();
    server.reconnect();
    await flush();

    expect(server.savedItems).toEqual([]);
    expect(showToast).not.toHaveBeenCalled();
  });

  it("saves one item when a cancelled item is entered again", async () => {
    server.disconnect();
    const cancelledForm = await openForm("My item");
    clickSave(cancelledForm);
    await flush();
    clickCancel(cancelledForm);
    server.reconnect();
    await flush();

    const form = await openForm("My item");
    clickSave(form);
    await flush();

    expect(server.savedItems).toEqual(["My item"]);
  });

  it("shows the same error when the connection fails immediately", async () => {
    server.stopResolving();
    const form = await openForm("My item");
    clickSave(form);
    await flush();

    expect(showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "serverUnreachableItemNotSaved",
    });
    expect(saveLoading(form)).toBe(false);

    server.reconnect();
    clickSave(form);
    await flush();
    expect(server.savedItems).toEqual(["My item"]);
  });

  it("shows an error, then saves one item when retried from the same form", async () => {
    jest.useFakeTimers();
    server.disconnect();
    const form = await openForm("My item");
    clickSave(form);
    await jest.advanceTimersByTimeAsync(10_000);

    expect(showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "serverUnreachableItemNotSaved",
    });
    expect(saveLoading(form)).toBe(false);

    server.reconnect();
    await jest.advanceTimersByTimeAsync(0);
    expect(server.savedItems).toEqual([]);

    clickSave(form);
    await jest.advanceTimersByTimeAsync(0);
    expect(server.savedItems).toEqual(["My item"]);
  });
});
