import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { lastValueFrom, toArray } from "rxjs";

import { SecretListView, SecretService } from "@bitwarden/bit-sm";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";

import { SecretListService } from "./secret-list.service";

describe("SecretListService", () => {
  const organizationId = "org-1" as OrganizationId;
  const secretService = mock<SecretService>();
  const logService = mock<LogService>();
  let service: SecretListService;

  beforeEach(() => {
    jest.resetAllMocks();
    TestBed.configureTestingModule({
      providers: [
        SecretListService,
        { provide: SecretService, useValue: secretService },
        { provide: LogService, useValue: logService },
      ],
    });
    service = TestBed.inject(SecretListService);
  });

  it("emits loading, then the organization's secrets", async () => {
    const secrets = [Object.assign(new SecretListView(), { id: "secret-1", name: "Synthetic" })];
    secretService.getSecrets.mockResolvedValue(secrets);

    const states = await lastValueFrom(service.list$(organizationId).pipe(toArray()));

    expect(secretService.getSecrets).toHaveBeenCalledWith(organizationId);
    expect(states).toEqual([{ status: "loading" }, { status: "loaded", secrets }]);
  });

  it("does not request anything until subscribed", () => {
    service.list$(organizationId);
    expect(secretService.getSecrets).not.toHaveBeenCalled();
  });

  it("reports an error state without logging the underlying error", async () => {
    const failure = new Error("synthetic-sensitive-detail");
    secretService.getSecrets.mockRejectedValue(failure);

    const states = await lastValueFrom(service.list$(organizationId).pipe(toArray()));

    expect(states).toEqual([{ status: "loading" }, { status: "error" }]);
    expect(logService.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logService.error.mock.calls)).not.toContain("synthetic-sensitive-detail");
  });

  it("lists the secrets of one project", async () => {
    const secrets = [Object.assign(new SecretListView(), { id: "secret-1", name: "Synthetic" })];
    secretService.getSecretsByProject.mockResolvedValue(secrets);

    const states = await lastValueFrom(
      service.listByProject$(organizationId, "project-1").pipe(toArray()),
    );

    expect(secretService.getSecretsByProject).toHaveBeenCalledWith(organizationId, "project-1");
    expect(states).toEqual([{ status: "loading" }, { status: "loaded", secrets }]);
  });
});
