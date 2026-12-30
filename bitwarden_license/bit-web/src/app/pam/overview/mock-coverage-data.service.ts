import { Injectable, inject } from "@angular/core";
import { Router } from "@angular/router";

import { OrganizationId } from "@bitwarden/common/types/guid";

import { CoverageDataService, CoverageGapResponse } from "./coverage-data.service";

// Real ids from the local development organization ("Rohan Test Org").
const FOLDER = {
  /** Enabled rule; the owner is a member. */
  gatedMember: "98e1f8f5-99e6-49b6-84ae-b4ce009c658b",
  gatedMember2: "9146c78e-c4bd-494f-ab66-b4d400a2e737",
  gatedMember3: "1f36ebfe-47b5-4b9b-930f-b4ce005eb69a",
  gatedMember4: "d046bb1e-3632-4f25-abfb-b50d00ecae80",
  gatedMember5: "88ba5875-68bd-4177-90c8-b4e500ddb3c3",
  /** No rule; the owner is a member. */
  ungatedMember: "ee1cae58-66b7-4212-a63e-b4ce008210b7",
  /** Its rule is disabled, so it counts as ungoverned; the owner is a member. */
  ungatedDisabledRule: "0e260ae0-1261-4985-bbfb-b4dc00a760b7",
  ungatedDisabledRule2: "bf77945c-ad8d-430b-ad6e-b4ce005e0293",
  /** "Created By User": the owner is NOT a member, so only an admin read can name it. */
  nonMember: "21410b35-7031-479b-9341-b4ce007c7078",
  /** Exists nowhere, as for a shared folder deleted after the server read. */
  deleted: "f01de1e7-0000-4000-8000-000000000001",
  deleted2: "f01de1e8-0000-4000-8000-000000000002",
} as const;

const ITEM = {
  /** Login in an ungated, a disabled-rule and a gated folder (a real gap). */
  login: "2f0fc7bc-cb00-439e-a08c-b50500beeb0d",
  /** In an ungated and a gated folder (a real gap). */
  twoFolders: "ab94b8d5-c599-4cfd-a135-b50800d78831",
  /** Reachable by the member only through a gated folder, so they sync it restricted. */
  restricted: "cc438de7-8aaf-4bcc-b366-b4ce007ce0e0",
  login2: "364e4bf9-aa6f-46c4-8256-b4ce005eceb0",
  note: "a0783aba-64c8-4fd9-ad7a-b4ce007dd649",
  login3: "5f4bb0b9-e75e-4d1a-8ee5-b4ce007e60cc",
  note2: "0c7faaa4-2eea-430e-bb63-b4ce008222cc",
  login4: "6fc27614-65a6-4e1f-b96e-b4ce009ca409",
  login5: "df5c439d-c8a2-425b-8e9d-b4d400a34b44",
  /**
   * "Coverage non-member item", only in the non-member folder: the owner (manage all off) cannot
   * name it, the Custom member who created it can.
   */
  nonMember: "e7aad61a-46ac-4bde-b2e9-b52e009b4360",
  /** Exists nowhere, as for an item deleted after the server read. */
  deleted: "c1de1e7e-0000-4000-8000-000000000001",
  deleted2: "c1de1e7f-0000-4000-8000-000000000002",
} as const;

const gap = (
  cipherId: string,
  gatedCollectionIds: string[],
  ungatedCollectionIds: string[],
): CoverageGapResponse => ({
  cipherId,
  gatedCollectionIds,
  ungatedCollectionIds,
  // The page never reads the rule ids, so one real one stands in for all.
  gatingRuleIds: ["0c71d5cc-fe7a-4c2b-98a7-b4e4007dd6c6"],
});

/**
 * TEMPORARY: stands in for the coverage gaps endpoint until the server deploys it. Delete with
 * this file once `CoverageDataService` has an SDK-backed implementation.
 *
 * Ids only, like the real response, so every name resolves (or does not) through the same path it
 * will in production. Each row covers one naming case. What a viewer sees depends on who they are:
 *
 * | Row                          | Owner/Admin, manage all on | Owner/Admin, manage all off | Custom, Access Reports only |
 * | ---------------------------- | -------------------------- | --------------------------- | --------------------------- |
 * | member item, member folders  | names                      | names                       | names, if a member          |
 * | non-member item              | name (admin read)          | Unknown item                | Unknown item                |
 * | non-member folder            | name (admin read)          | name (admin read)           | Unknown shared folder       |
 * | deleted item                 | Unknown item               | Unknown item                | Unknown item                |
 * | deleted folder               | Unknown shared folder      | Unknown shared folder       | Unknown shared folder       |
 *
 * "Member" is the owner's (rsunejatest) membership. The local Custom member (rsunejauser) is in
 * every folder, so once given Access Reports they see every real name, the non-member folder too.
 *
 * A Custom member who also holds "Edit any collection" sees what an Owner with manage all on sees;
 * one with only "Delete any collection" gets folder names but not item names.
 *
 * On any other organization no id matches, so every row shows its fallback.
 */
export const MOCK_COVERAGE_GAPS: CoverageGapResponse[] = [
  // Everything resolves for any viewer who is a member: login subtitle, "+1" in Accessible in.
  gap(ITEM.login, [FOLDER.gatedMember], [FOLDER.ungatedMember, FOLDER.ungatedDisabledRule]),
  gap(ITEM.twoFolders, [FOLDER.gatedMember2], [FOLDER.ungatedMember]),
  // Restricted (gated) copy in the member's sync still carries its name.
  gap(ITEM.restricted, [FOLDER.gatedMember3, FOLDER.gatedMember4], [FOLDER.nonMember]),
  // Non-member folder in each column, so each shows its admin-read name or its fallback.
  gap(ITEM.login2, [FOLDER.nonMember], [FOLDER.ungatedDisabledRule2]),
  // Deleted folder among real ones: the fallback sits behind "+N" too.
  gap(ITEM.note, [FOLDER.gatedMember], [FOLDER.ungatedDisabledRule2, FOLDER.deleted]),
  // Deleted folder as the only Controlled in folder, so the purple chip shows the fallback.
  gap(ITEM.login3, [FOLDER.deleted2], [FOLDER.ungatedMember, FOLDER.ungatedDisabledRule]),
  // Item the owner is not a member of: "Unknown item" for them, its name for the member.
  gap(ITEM.nonMember, [FOLDER.gatedMember2], [FOLDER.nonMember]),
  // Deleted item, real folders: the item falls back on its own.
  gap(ITEM.deleted, [FOLDER.gatedMember5], [FOLDER.ungatedMember]),
  // Deleted item in deleted and non-member folders: the row a viewer with no access sees.
  gap(ITEM.deleted2, [FOLDER.deleted2], [FOLDER.deleted, FOLDER.nonMember]),
  // Plain rows, so search, the filter and the sort have something to work on.
  gap(ITEM.note2, [FOLDER.gatedMember2], [FOLDER.ungatedDisabledRule]),
  gap(ITEM.login4, [FOLDER.gatedMember], [FOLDER.ungatedMember]),
  gap(ITEM.login5, [FOLDER.gatedMember2], [FOLDER.ungatedDisabledRule2]),
];

/** Long enough to see the loading skeleton. */
const MOCK_LATENCY_MS = 600;

/**
 * Serves {@link MOCK_COVERAGE_GAPS}. Add `?coverageMock=empty` or `?coverageMock=error` to the
 * page URL to see the "no gaps" and error states.
 */
@Injectable()
export class MockCoverageDataService extends CoverageDataService {
  private readonly router = inject(Router);

  async getCoverageGaps(_organizationId: OrganizationId): Promise<CoverageGapResponse[]> {
    await new Promise((resolve) => setTimeout(resolve, MOCK_LATENCY_MS));
    // Off the router, since a route provider's `ActivatedRoute` is the root route.
    const scenario = this.router.routerState.snapshot.root.queryParamMap.get("coverageMock");
    if (scenario === "error") {
      throw new Error("Mock coverage request failed");
    }
    if (scenario === "empty") {
      return [];
    }
    return MOCK_COVERAGE_GAPS.map((gap) => ({
      ...gap,
      gatedCollectionIds: [...gap.gatedCollectionIds],
      ungatedCollectionIds: [...gap.ungatedCollectionIds],
      gatingRuleIds: [...gap.gatingRuleIds],
    }));
  }
}
