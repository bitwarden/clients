import { TestBed } from "@angular/core/testing";
import { FormControl } from "@angular/forms";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { ProjectView, SecretListView, SecretProjectView } from "@bitwarden/bit-sm";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { DialogService, ToastService } from "@bitwarden/components";

import { ProjectListService } from "./project-list.service";
import { SecretDetailService } from "./secret-detail.service";
import { SecretListService, SecretListState } from "./secret-list.service";
import { SecretViewDialogComponent } from "./secret-view-dialog.component";
import { SecretsComponent } from "./secrets.component";

function secret(name: string, projects: string[] = []) {
  return Object.assign(new SecretListView(), {
    id: `id-${name}`,
    name,
    revisionDate: "2026-01-01T00:00:00Z",
    projects: projects.map((project) =>
      Object.assign(new SecretProjectView(), { id: `p-${project}`, name: project }),
    ),
  });
}

describe("SecretsComponent", () => {
  let harness: RouterTestingHarness;
  let component: SecretsComponent;
  const secretList = mock<SecretListService>();
  const secretDetail = mock<SecretDetailService>();
  const projectList = mock<ProjectListService>();
  const dialogService = mock<DialogService>();
  const platformUtils = mock<PlatformUtilsService>();
  const toastService = mock<ToastService>();
  const listsByOrganization: Record<string, SecretListState> = {};

  const text = () => harness.routeNativeElement?.textContent ?? "";
  const search = () => component["searchControl"] as FormControl<string>;

  async function open(organizationId: string, path = "secrets") {
    component = await harness.navigateByUrl(`/${organizationId}/${path}`, SecretsComponent);
    harness.detectChanges();
  }

  beforeEach(async () => {
    listsByOrganization["org-a"] = {
      status: "loaded",
      secrets: [secret("alpha-key", ["Payments"]), secret("beta-key")],
    };
    listsByOrganization["org-b"] = { status: "loaded", secrets: [secret("gamma-key")] };
    secretList.list$
      .mockReset()
      .mockImplementation((id: OrganizationId) => of(listsByOrganization[id]));

    secretDetail.value.mockReset();
    dialogService.open.mockReset();
    platformUtils.copyToClipboard.mockReset();
    toastService.showToast.mockReset();

    TestBed.configureTestingModule({
      providers: [
        // `:organizationId` sits on the parent route, as in the real Secrets Manager layout.
        provideRouter([
          {
            path: ":organizationId",
            children: [
              { path: "secrets", component: SecretsComponent },
              { path: "projects/:projectId", component: SecretsComponent },
            ],
          },
        ]),
        provideNoopAnimations(),
        { provide: SecretListService, useValue: secretList },
        { provide: SecretDetailService, useValue: secretDetail },
        { provide: ProjectListService, useValue: projectList },
        { provide: DialogService, useValue: dialogService },
        { provide: PlatformUtilsService, useValue: platformUtils },
        { provide: ToastService, useValue: toastService },
        {
          provide: I18nService,
          useValue: { t: (key: string, ...args: string[]) => [key, ...args].join(" ") },
        },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  it("lists the secrets of the organization in the route", async () => {
    await open("org-a");

    expect(secretList.list$).toHaveBeenCalledWith("org-a");
    expect(text()).toContain("secrets");
    expect(text()).toContain("alpha-key");
    expect(text()).toContain("Payments");
    expect(text()).toContain("unassigned");
  });

  it("follows the route to another organization", async () => {
    await open("org-a");
    await open("org-b");

    expect(secretList.list$).toHaveBeenLastCalledWith("org-b");
    expect(text()).toContain("gamma-key");
    expect(text()).not.toContain("alpha-key");
  });

  it("filters by secret and project name", async () => {
    await open("org-a");

    search().setValue("PAYMENTS");
    harness.detectChanges();
    expect(text()).toContain("alpha-key");
    expect(text()).not.toContain("beta-key");

    search().setValue("nothing-matches");
    harness.detectChanges();
    expect(text()).toContain("secretsNoItemsTitle");
  });

  it("shows loading and error states", async () => {
    listsByOrganization["org-a"] = { status: "loading" };
    await open("org-a");
    expect(harness.routeNativeElement?.querySelector("bit-spinner")).not.toBeNull();

    listsByOrganization["org-b"] = { status: "error" };
    await open("org-b");
    expect(harness.routeNativeElement?.querySelector('[role="alert"]')?.textContent).toContain(
      "errorOccurred",
    );
  });

  it("opens the read-only view for a secret", async () => {
    await open("org-a");
    const detail$ = of({ status: "loading" } as const);
    secretDetail.secret$.mockReturnValue(detail$);

    harness.routeNativeElement?.querySelector<HTMLButtonElement>("button[bitLink]")?.click();

    expect(secretDetail.secret$).toHaveBeenCalledWith("id-alpha-key");
    expect(dialogService.open).toHaveBeenCalledWith(SecretViewDialogComponent, {
      data: { secret$: detail$ },
    });
  });

  it("copies a name and a UUID without fetching the value", async () => {
    await open("org-a");
    const row = secret("alpha-key");

    component["copySecretName"](row);
    component["copySecretUuid"](row);

    expect(platformUtils.copyToClipboard).toHaveBeenNthCalledWith(1, "alpha-key");
    expect(platformUtils.copyToClipboard).toHaveBeenNthCalledWith(2, "id-alpha-key");
    expect(secretDetail.value).not.toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "success",
      message: "valueCopied uuid",
    });
  });

  it("fetches and copies a value on demand", async () => {
    await open("org-a");
    secretDetail.value.mockResolvedValue("synthetic-value");

    await component["copySecretValue"](secret("alpha-key"));

    expect(secretDetail.value).toHaveBeenCalledWith("id-alpha-key");
    expect(platformUtils.copyToClipboard).toHaveBeenCalledWith("synthetic-value");
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "success",
      message: "valueCopied value",
    });
  });

  it("copies nothing when the value cannot be loaded", async () => {
    await open("org-a");
    secretDetail.value.mockResolvedValue(undefined);

    await component["copySecretValue"](secret("alpha-key"));

    expect(platformUtils.copyToClipboard).not.toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "errorOccurred",
    });
  });

  it("lists one project's secrets under its name", async () => {
    secretList.listByProject$.mockReturnValue(
      of({ status: "loaded", secrets: [secret("delta-key", ["Payments"])] }),
    );
    projectList.project$.mockReturnValue(
      of(Object.assign(new ProjectView(), { id: "p-Payments", name: "Payments" })),
    );

    await open("org-a", "projects/p-Payments");

    expect(secretList.listByProject$).toHaveBeenCalledWith("org-a", "p-Payments");
    expect(projectList.project$).toHaveBeenCalledWith("p-Payments");
    expect(harness.routeNativeElement?.querySelector("h1")?.textContent).toContain("Payments");
    expect(text()).toContain("delta-key");
    expect(harness.routeNativeElement?.querySelector("a[bitLink]")?.getAttribute("href")).toBe(
      "/org-a/projects",
    );
  });
});
