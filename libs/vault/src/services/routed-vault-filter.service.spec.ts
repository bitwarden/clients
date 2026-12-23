import { TestBed } from "@angular/core/testing";
import { ActivatedRoute, convertToParamMap, ParamMap } from "@angular/router";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { CollectionId, OrganizationId } from "@bitwarden/common/types/guid";

import { RoutedVaultFilterModel } from "../models/routed-vault-filter.model";

import { RoutedVaultFilterService } from "./routed-vault-filter.service";

describe("RoutedVaultFilterService", () => {
  function setup(queryParams: Record<string, string> = {}) {
    const paramMap = new BehaviorSubject<ParamMap>(convertToParamMap({}));
    const queryParamMap = new BehaviorSubject<ParamMap>(convertToParamMap(queryParams));

    TestBed.configureTestingModule({
      providers: [
        RoutedVaultFilterService,
        { provide: ActivatedRoute, useValue: { paramMap, queryParamMap } },
      ],
    });

    return TestBed.inject(RoutedVaultFilterService);
  }

  describe("filter$ reader", () => {
    it("reads the collection from the legacy collectionId query param", async () => {
      const service = setup({ collectionId: "col-legacy" });

      const filter = await firstValueFrom(service.filter$);

      expect(filter.collectionId).toBe("col-legacy");
    });

    it("reads the collection from the new sharedFolderId query param", async () => {
      const service = setup({ sharedFolderId: "col-new" });

      const filter = await firstValueFrom(service.filter$);

      expect(filter.collectionId).toBe("col-new");
    });

    it("prefers sharedFolderId over collectionId when both are present", async () => {
      const service = setup({ sharedFolderId: "col-new", collectionId: "col-legacy" });

      const filter = await firstValueFrom(service.filter$);

      expect(filter.collectionId).toBe("col-new");
    });

    it("leaves the collection undefined when neither param is present", async () => {
      const service = setup({});

      const filter = await firstValueFrom(service.filter$);

      expect(filter.collectionId).toBeUndefined();
    });

    it("reads the controlled-access child from its query param", async () => {
      const service = setup({ controlledAccess: "privileged" });

      const filter = await firstValueFrom(service.filter$);

      expect(filter.controlledAccess).toBe("privileged");
    });

    it("leaves controlled access undefined when the param is absent", async () => {
      const service = setup({});

      const filter = await firstValueFrom(service.filter$);

      expect(filter.controlledAccess).toBeUndefined();
    });
  });

  describe("createRoute writer", () => {
    const filter: RoutedVaultFilterModel = { collectionId: "col-1" as CollectionId };

    it("writes sharedFolderId and clears the legacy collectionId", () => {
      const service = setup();

      const [, extras] = service.createRoute(filter);

      expect(extras?.queryParams).toMatchObject({
        collectionId: null,
        sharedFolderId: "col-1",
      });
    });

    it("writes vaultId and clears the legacy organizationId", () => {
      const service = setup();

      const [, extras] = service.createRoute({ organizationId: "org-1" as OrganizationId });

      expect(extras?.queryParams).toMatchObject({
        vaultId: "org-1",
        organizationId: null,
      });
    });

    it("clears the controlled-access param when the filter carries no child", () => {
      const service = setup();

      const [, extras] = service.createRoute(filter);

      expect(extras?.queryParams).toMatchObject({ controlledAccess: null });
    });

    it("writes the selected controlled-access child", () => {
      const service = setup();

      const [, extras] = service.createRoute({ controlledAccess: "privileged" });

      expect(extras?.queryParams).toMatchObject({ controlledAccess: "privileged" });
    });

    it("merges query params so unrelated params are preserved", () => {
      const service = setup();

      const [, extras] = service.createRoute(filter);

      expect(extras?.queryParamsHandling).toBe("merge");
    });
  });
});
