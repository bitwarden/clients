import { CipherType } from "../enums";
import { CipherView } from "../models/view/cipher.view";
import { LoginView } from "../models/view/login.view";

import { comparableEditRequest, sameEditRequest } from "./comparable-edit-request";

describe("sameEditRequest", () => {
  const view = (overrides: Partial<CipherView> = {}): CipherView =>
    Object.assign(new CipherView(), {
      id: "5f8e2c1a-3b4d-4e6f-9a7b-1c2d3e4f5a6b",
      type: CipherType.Login,
      name: "name",
      login: new LoginView(),
      ...overrides,
    });

  it("matches identical views", () => {
    expect(sameEditRequest(view(), view())).toBe(true);
  });

  it("ignores the revision date", () => {
    expect(
      sameEditRequest(
        view({ revisionDate: new Date("2025-01-01T00:00:00.000Z") }),
        view({ revisionDate: new Date("2026-01-01T00:00:00.000Z") }),
      ),
    ).toBe(true);
  });

  it("treats null and undefined as the same absent value", () => {
    expect(sameEditRequest(view({ notes: null }), view({ notes: undefined }))).toBe(true);
  });

  it.each([
    ["an empty string", { notes: "" }],
    ["a changed value", { name: "changed" }],
  ])("tells an absent value from %s", (_, overrides) => {
    expect(sameEditRequest(view({ notes: undefined }), view(overrides))).toBe(false);
  });

  it("tells false from an absent value", () => {
    const unset = view();
    const off = view();
    off.login.httpAuthenticationEnabled = false;

    expect(sameEditRequest(unset, off)).toBe(false);
  });
});

describe("comparableEditRequest", () => {
  it("leaves out the revision date and null values", () => {
    const view = Object.assign(new CipherView(), {
      id: "5f8e2c1a-3b4d-4e6f-9a7b-1c2d3e4f5a6b",
      name: "name",
      notes: null,
      revisionDate: new Date("2025-01-01T00:00:00.000Z"),
    });

    const request = comparableEditRequest(view) as Record<string, unknown>;

    expect(request).not.toHaveProperty("revisionDate");
    expect(request).not.toHaveProperty("notes");
    expect(request.name).toBe("name");
  });
});
