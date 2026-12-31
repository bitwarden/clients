import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { lastValueFrom, toArray } from "rxjs";

import { SecretService, SecretView } from "@bitwarden/bit-sm";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";

import { SecretDetailService } from "./secret-detail.service";

describe("SecretDetailService", () => {
  const secretService = mock<SecretService>();
  const logService = mock<LogService>();
  const secret = Object.assign(new SecretView(), { id: "secret-1", value: "synthetic-value" });
  let service: SecretDetailService;

  beforeEach(() => {
    jest.resetAllMocks();
    TestBed.configureTestingModule({
      providers: [
        SecretDetailService,
        { provide: SecretService, useValue: secretService },
        { provide: LogService, useValue: logService },
      ],
    });
    service = TestBed.inject(SecretDetailService);
  });

  it("emits loading, then the secret", async () => {
    secretService.getBySecretId.mockResolvedValue(secret);

    const states = await lastValueFrom(service.secret$("secret-1").pipe(toArray()));

    expect(secretService.getBySecretId).toHaveBeenCalledWith("secret-1");
    expect(states).toEqual([{ status: "loading" }, { status: "loaded", secret }]);
  });

  it("does not request anything until subscribed", () => {
    service.secret$("secret-1");
    expect(secretService.getBySecretId).not.toHaveBeenCalled();
  });

  it("returns the value on demand", async () => {
    secretService.getBySecretId.mockResolvedValue(secret);

    await expect(service.value("secret-1")).resolves.toBe("synthetic-value");
  });

  it("reports failures without logging the underlying error", async () => {
    secretService.getBySecretId.mockRejectedValue(new Error("synthetic-sensitive-detail"));

    const states = await lastValueFrom(service.secret$("secret-1").pipe(toArray()));
    const value = await service.value("secret-1");

    expect(states).toEqual([{ status: "loading" }, { status: "error" }]);
    expect(value).toBeUndefined();
    expect(logService.error).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(logService.error.mock.calls)).not.toContain("synthetic-sensitive-detail");
  });
});
