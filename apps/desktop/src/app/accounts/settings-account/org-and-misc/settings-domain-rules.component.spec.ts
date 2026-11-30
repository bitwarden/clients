import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { DomainsResponse } from "@bitwarden/common/models/response/domains.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { ToastService } from "@bitwarden/components";

import { SettingsDomainRulesComponent } from "./settings-domain-rules.component";

describe("SettingsDomainRulesComponent", () => {
  let fixture: ComponentFixture<SettingsDomainRulesComponent>;
  let component: SettingsDomainRulesComponent;
  let apiService: MockProxy<ApiService>;
  let validationService: MockProxy<ValidationService>;
  let syncService: MockProxy<SyncService>;
  let toastService: MockProxy<ToastService>;
  let logService: MockProxy<LogService>;

  const domainsResponse = () =>
    new DomainsResponse({
      EquivalentDomains: [["example.com", "example.net"]],
      GlobalEquivalentDomains: [
        { Type: 1, Domains: ["google.com", "gmail.com"], Excluded: false },
        { Type: 2, Domains: ["apple.com", "icloud.com"], Excluded: true },
      ],
    });

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);

  async function create() {
    fixture = TestBed.createComponent(SettingsDomainRulesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    apiService = mock<ApiService>();
    validationService = mock<ValidationService>();
    syncService = mock<SyncService>();
    toastService = mock<ToastService>();
    logService = mock<LogService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    apiService.getSettingsDomains.mockResolvedValue(domainsResponse());
    apiService.putSettingsDomains.mockResolvedValue(domainsResponse());
    syncService.fullSync.mockResolvedValue(true);

    await TestBed.configureTestingModule({
      imports: [SettingsDomainRulesComponent],
      providers: [
        { provide: ApiService, useValue: apiService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        { provide: ValidationService, useValue: validationService },
        { provide: SyncService, useValue: syncService },
        { provide: ToastService, useValue: toastService },
      ],
    }).compileComponents();
  });

  it("is always available", async () => {
    await create();

    expect(component.available()).toBe(true);
  });

  it("renders the group header, segmented card and row id", async () => {
    await create();

    const group = query("[role='group']");
    expect(group?.getAttribute("aria-labelledby")).toBe("settings-domain-rules-header");
    expect(query("h3#settings-domain-rules-header")).not.toBeNull();
    expect(query("bit-card-segmented")).not.toBeNull();
    expect(query("#settings-row-domainRules")).not.toBeNull();
  });

  it("loads custom and global equivalent domains", async () => {
    await create();

    const textarea = query("#settings-domain-rules_textarea_custom-0") as HTMLTextAreaElement;
    expect(textarea.value).toBe("example.com, example.net");
    expect(
      fixture.debugElement.queryAll(By.css("[data-testid='settings-global-domain']")),
    ).toHaveLength(2);
    const states = fixture.debugElement
      .queryAll(By.css("[data-testid='settings-switch-state']"))
      .map((el) => el.nativeElement.textContent.trim());
    expect(states).toEqual(["turnedOn", "turnedOff"]);
  });

  it("hides the global list until it is expanded", async () => {
    await create();

    const toggle = query("#settings-domain-rules_button_toggle-global") as HTMLButtonElement;
    const list = query("#settings-domain-rules-global-list") as HTMLElement;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(list.hidden).toBe(true);

    toggle.click();
    fixture.detectChanges();

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(list.hidden).toBe(false);
  });

  it("shows an error state with retry when loading fails", async () => {
    apiService.getSettingsDomains.mockRejectedValueOnce(new Error("network"));

    await create();

    expect(query("[data-testid='settings-domain-rules-error']")).not.toBeNull();
    expect(query("#settings-domain-rules_button_save")).toBeNull();

    (query("#settings-domain-rules_button_retry") as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(apiService.getSettingsDomains).toHaveBeenCalledTimes(2);
    expect(query("[data-testid='settings-domain-rules-error']")).toBeNull();
  });

  it("adds and removes custom domains", async () => {
    await create();

    (query("#settings-domain-rules_button_add") as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(query("#settings-domain-rules_textarea_custom-1")).not.toBeNull();

    (query("#settings-domain-rules_button_remove-0") as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(query("#settings-domain-rules_textarea_custom-1")).toBeNull();
  });

  it("customizing a global rule excludes it and copies it into the custom list", async () => {
    await create();

    (query("#settings-domain-rules_button_customize-1") as HTMLButtonElement).click();
    fixture.detectChanges();

    const copied = query("#settings-domain-rules_textarea_custom-1") as HTMLTextAreaElement;
    expect(copied.value).toBe("google.com, gmail.com");
    expect(component["globalIncluded"].at(0).value).toBe(false);
  });

  it("saves trimmed custom domains and excluded global rules, then syncs", async () => {
    await create();
    component["customDomains"].at(0).setValue(" a.com ,b.com, ");
    component["addCustomDomain"]("   ");
    component["globalIncluded"].at(1).setValue(false);

    await component["save"]();

    expect(apiService.putSettingsDomains).toHaveBeenCalledWith(
      expect.objectContaining({
        equivalentDomains: [["a.com", "b.com"]],
        excludedGlobalEquivalentDomains: [2],
      }),
    );
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "domainsUpdated" }),
    );
    expect(syncService.fullSync).toHaveBeenCalledWith(true);
  });

  it("sends null lists when nothing is customised or excluded", async () => {
    apiService.getSettingsDomains.mockResolvedValue(
      new DomainsResponse({
        EquivalentDomains: null,
        GlobalEquivalentDomains: [{ Type: 1, Domains: ["google.com"], Excluded: false }],
      }),
    );
    await create();

    await component["save"]();

    expect(apiService.putSettingsDomains).toHaveBeenCalledWith(
      expect.objectContaining({ equivalentDomains: null, excludedGlobalEquivalentDomains: null }),
    );
  });

  it("shows the API error and does not toast or sync when saving fails", async () => {
    await create();
    const error = new Error("bad request");
    apiService.putSettingsDomains.mockRejectedValueOnce(error);

    await component["save"]();

    expect(validationService.showError).toHaveBeenCalledWith(error);
    expect(toastService.showToast).not.toHaveBeenCalled();
    expect(syncService.fullSync).not.toHaveBeenCalled();
  });

  it("keeps the success result when the follow-up sync fails", async () => {
    await create();
    syncService.fullSync.mockRejectedValueOnce(new Error("sync"));

    await component["save"]();

    expect(toastService.showToast).toHaveBeenCalled();
    expect(logService.error).toHaveBeenCalled();
  });
});
