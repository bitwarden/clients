import type { OrganizationId } from "@bitwarden/common/types/guid";

import type { GatingGapRow, GovernanceSnapshot } from "./governance";
import { GovernanceApiService } from "./governance-api.service";
import { buildGatingGapRows, buildSnapshot } from "./governance-builders";
import { GovernanceDataService } from "./governance-data.service";
import type {
  GovernanceGatingGapResponse,
  GovernancePageResponse,
  GovernanceSummaryResponse,
} from "./responses/governance.response";

/** Rows per request: the server's maximum, so the cap below is a cap on requests, not on rows. */
export const GOVERNANCE_PAGE_SIZE = 500;

/**
 * The most pages followed for one list. The server's own ceiling is 20 pages of 500. A list still continuing after this many pages is treated
 * as incomplete and its metric is hidden, never shown from the pages read so far.
 */
export const GOVERNANCE_PAGE_CAP = 20;

function statusOf(error: unknown): number | undefined {
  return (error as { statusCode?: number } | null)?.statusCode;
}

/**
 * The server pages gating gaps by offset and recomputes the list for every page, so a change
 * between two page reads can shift the list: an item then repeats on the next page, or slips
 * between two pages and is never read. Such a read is not one whole list, so it is treated like
 * any other incomplete read and hidden. It counts as whole only when every page reports the same
 * `totalCount`, the rows add up to it, and no item appears twice.
 */
function isConsistentGapList(
  pages: readonly Pick<
    GovernancePageResponse<GovernanceGatingGapResponse>,
    "data" | "totalCount"
  >[],
): boolean {
  const total = pages[0]?.totalCount ?? 0;
  const ids = pages.flatMap((page) => page.data.map((gap) => gap.cipherId));
  return (
    pages.every((page) => page.totalCount === total) &&
    ids.length === total &&
    new Set(ids).size === ids.length
  );
}

/**
 * Builds the Access coverage figures from the governance API. No client-side composition of vault reads: the
 * server counts over the whole organization, so a figure is complete whenever its section is
 * present and its own completeness flag allows it.
 */
export class DefaultGovernanceDataService extends GovernanceDataService {
  constructor(private readonly api: GovernanceApiService) {
    super();
  }

  async snapshot(organizationId: OrganizationId): Promise<GovernanceSnapshot | null> {
    let summary: GovernanceSummaryResponse;
    try {
      summary = await this.api.getSummary(organizationId);
    } catch (error) {
      const status = statusOf(error);
      if (status === 403 || status === 404) {
        return null;
      }
      throw error;
    }
    return buildSnapshot({ organizationId, summary });
  }

  async gatingGaps(organizationId: OrganizationId): Promise<GatingGapRow[] | null> {
    const pages = await this.readAll((continuationToken) =>
      this.api.listGatingGaps(organizationId, {
        pageSize: GOVERNANCE_PAGE_SIZE,
        continuationToken,
      }),
    );
    return pages == null || !isConsistentGapList(pages) ? null : buildGatingGapRows(pages);
  }

  /**
   * Every page of a list in order, or `null` when a page is refused or fails, `accept` rejects a
   * page, or the list is still continuing after {@link GOVERNANCE_PAGE_CAP} pages.
   */
  private async readAll<T>(
    read: (continuationToken: string | undefined) => Promise<GovernancePageResponse<T>>,
    accept: (page: GovernancePageResponse<T>) => boolean = () => true,
  ): Promise<GovernancePageResponse<T>[] | null> {
    const pages: GovernancePageResponse<T>[] = [];
    let continuationToken: string | undefined;
    try {
      for (let index = 0; index < GOVERNANCE_PAGE_CAP; index++) {
        const page = await read(continuationToken);
        if (!accept(page)) {
          return null;
        }
        pages.push(page);
        if (page.continuationToken == null) {
          return pages;
        }
        continuationToken = page.continuationToken;
      }
      return null;
    } catch {
      // Dropped on purpose; a 404 (audit kill switch) and a 403 hide the metric the same way.
      return null;
    }
  }
}
