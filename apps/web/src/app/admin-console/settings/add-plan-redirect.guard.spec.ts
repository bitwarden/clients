import { TestBed } from "@angular/core/testing";
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot } from "@angular/router";

import { addPlanRedirectGuard } from "./add-plan-redirect.guard";

describe("addPlanRedirectGuard", () => {
  const _state = Object.freeze({}) as RouterStateSnapshot;
  const urlTree = { toString: () => "/settings/add-plan" };
  const createUrlTree = jest.fn().mockReturnValue(urlTree);

  beforeEach(() => {
    createUrlTree.mockClear();

    TestBed.configureTestingModule({
      providers: [{ provide: Router, useValue: { createUrlTree } }],
    });
  });

  function runGuard(route: ActivatedRouteSnapshot) {
    // Run the guard within injection context so `inject` works as you'd expect
    return TestBed.runInInjectionContext(() => addPlanRedirectGuard(route, _state));
  }

  it("redirects to settings/add-plan", () => {
    const route = Object.freeze({ queryParams: {}, fragment: null }) as ActivatedRouteSnapshot;

    expect(runGuard(route)).toBe(urlTree);
    expect(createUrlTree).toHaveBeenCalledWith(["/settings/add-plan"], {
      queryParams: {},
      fragment: undefined,
    });
  });

  it("preserves marketing deep-link query params and the fragment on redirect", () => {
    const route = Object.freeze({
      queryParams: { plan: "enterprise", product: "1", trialLength: "7" },
      fragment: "some-anchor",
    }) as unknown as ActivatedRouteSnapshot;

    expect(runGuard(route)).toBe(urlTree);
    expect(createUrlTree).toHaveBeenCalledWith(["/settings/add-plan"], {
      queryParams: { plan: "enterprise", product: "1", trialLength: "7" },
      fragment: "some-anchor",
    });
  });
});
