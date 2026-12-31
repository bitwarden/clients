/**
 * Jest needs to run in custom environment to mock Request/Response objects
 * @jest-environment ../../libs/shared/test.environment.ts
 */

import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { ApiService } from "../../abstractions/api.service";
import { DomainSettingsService } from "../../autofill/services/domain-settings.service";
import { Environment, EnvironmentService } from "../../platform/abstractions/environment.service";
import { CipherType } from "../enums";
import { CipherView } from "../models/view/cipher.view";
import { LoginUriView } from "../models/view/login-uri.view";
import { LoginView } from "../models/view/login.view";

import { DefaultChangeLoginPasswordService } from "./default-change-login-password.service";

describe("DefaultChangeLoginPasswordService", () => {
  let service: DefaultChangeLoginPasswordService;

  const mockApiService = mock<ApiService>();
  const mockDomainSettingsService = mock<DomainSettingsService>();

  const showFavicons$ = new BehaviorSubject<boolean>(true);

  beforeEach(() => {
    mockApiService.fetch.mockClear();
    mockApiService.fetch.mockImplementation(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ uri: null }) } as Response),
    );

    mockDomainSettingsService.showFavicons$ = showFavicons$;

    const mockEnvironmentService = {
      environment$: of({
        getIconsUrl: () => "https://icons.bitwarden.com",
      } as Environment),
    } as EnvironmentService;

    service = new DefaultChangeLoginPasswordService(
      mockApiService,
      mockEnvironmentService,
      mockDomainSettingsService,
    );
  });

  it("should return null for non-login ciphers", async () => {
    const cipher = {
      type: CipherType.Card,
    } as CipherView;

    const url = await service.getChangePasswordUrl(cipher);

    expect(url).toBeNull();
  });

  it("should return null when cipher.login is null", async () => {
    const cipher = {
      type: CipherType.Login,
      login: null,
    } as CipherView;

    const url = await service.getChangePasswordUrl(cipher);

    expect(url).toBeNull();
  });

  it("should return null for logins with no URIs", async () => {
    const cipher = {
      type: CipherType.Login,
      login: Object.assign(new LoginView(), { uris: [] as LoginUriView[] }),
    } as CipherView;

    const url = await service.getChangePasswordUrl(cipher);

    expect(url).toBeNull();
  });

  it("should return null for logins with no valid HTTP/HTTPS URIs", async () => {
    const cipher = {
      type: CipherType.Login,
      login: Object.assign(new LoginView(), {
        uris: [{ uri: "ftp://example.com" }],
      }),
    } as CipherView;

    const url = await service.getChangePasswordUrl(cipher);

    expect(url).toBeNull();
  });

  it.each([
    ["https://example.com", true],
    ["http://example.com", true],
    ["example.com", true],
    ["WIFI:T:WPA;S:HomeNetwork;P:password;;", false],
    ["ftp://example.com", false],
  ])("canChangePassword is %s for a login whose only URI is %s", (uri, expected) => {
    const cipher = {
      type: CipherType.Login,
      login: Object.assign(new LoginView(), { uris: [{ uri }] }),
    } as CipherView;

    expect(service.canChangePassword(cipher)).toBe(expected);
  });

  it("canChangePassword is true when any URI is HTTP(S), even if another is not", () => {
    const cipher = {
      type: CipherType.Login,
      login: Object.assign(new LoginView(), {
        uris: [{ uri: "WIFI:T:WPA;S:HomeNetwork;P:password;;" }, { uri: "https://example.com" }],
      }),
    } as CipherView;

    expect(service.canChangePassword(cipher)).toBe(true);
  });

  it("should call the icons url endpoint", async () => {
    const cipher = {
      type: CipherType.Login,
      login: Object.assign(new LoginView(), {
        uris: [{ uri: "https://example.com" }],
      }),
    } as CipherView;

    await service.getChangePasswordUrl(cipher);

    expect(mockApiService.fetch).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://icons.bitwarden.com/change-password-uri?uri=https%3A%2F%2Fexample.com%2F",
      }),
    );
  });

  it("should return the original URI when the API returns a non-ok response", async () => {
    mockApiService.fetch.mockImplementation(() =>
      Promise.resolve({ ok: false, json: () => Promise.resolve({}) } as Response),
    );

    const cipher = {
      type: CipherType.Login,
      login: Object.assign(new LoginView(), {
        uris: [{ uri: "https://example.com/" }],
      }),
    } as CipherView;

    const url = await service.getChangePasswordUrl(cipher);

    expect(url).toBe("https://example.com/");
  });

  it("should return the original URI when unable to verify the response", async () => {
    mockApiService.fetch.mockImplementation(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ uri: null }) } as Response),
    );

    const cipher = {
      type: CipherType.Login,
      login: Object.assign(new LoginView(), {
        uris: [{ uri: "https://example.com/" }],
      }),
    } as CipherView;

    const url = await service.getChangePasswordUrl(cipher);

    expect(url).toBe("https://example.com/");
  });

  it("should return the well known change url from the response", async () => {
    mockApiService.fetch.mockImplementation(() => {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ uri: "https://example.com/.well-known/change-password" }),
      } as Response);
    });

    const cipher = {
      type: CipherType.Login,
      login: Object.assign(new LoginView(), {
        uris: [{ uri: "https://example.com/" }, { uri: "https://working.com/" }],
      }),
    } as CipherView;

    const url = await service.getChangePasswordUrl(cipher);

    expect(url).toBe("https://example.com/.well-known/change-password");
  });

  it("should try the next URI if the first one fails", async () => {
    mockApiService.fetch.mockImplementation((request) => {
      if (request.url.includes("no-wellknown.com")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ uri: null }),
        } as Response);
      }

      if (request.url.includes("working.com")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ uri: "https://working.com/.well-known/change-password" }),
        } as Response);
      }

      throw new Error("Unexpected request");
    });

    const cipher = {
      type: CipherType.Login,
      login: Object.assign(new LoginView(), {
        uris: [{ uri: "https://no-wellknown.com/" }, { uri: "https://working.com/" }],
      }),
    } as CipherView;

    const url = await service.getChangePasswordUrl(cipher);

    expect(url).toBe("https://working.com/.well-known/change-password");
  });

  it("returns the first URI when `showFavicons$` setting is disabled", async () => {
    showFavicons$.next(false);

    const cipher = {
      type: CipherType.Login,
      login: Object.assign(new LoginView(), {
        uris: [{ uri: "https://example.com/" }, { uri: "https://another.com/" }],
      }),
    } as CipherView;

    const url = await service.getChangePasswordUrl(cipher);

    expect(url).toBe("https://example.com/");
    expect(mockApiService.fetch).not.toHaveBeenCalled();
  });
});
