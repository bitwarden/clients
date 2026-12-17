import { Command } from "commander";

import { ApprovalsService } from "@bitwarden/bit-common/pam/approvals";
import { PamNames } from "@bitwarden/bit-common/pam/shared";
import { Response } from "@bitwarden/cli/models/response";
import { ListResponse } from "@bitwarden/cli/models/response/list.response";

import {
  addNamesOption,
  addPamHelp,
  createPamNameResolver,
  createPamSdkService,
  PamBaseProgram,
  PamContext,
  PamNamesOptions,
} from "../shared";

import { ApprovalRowResponse, ManagedLeaseResponse } from "./approval.response";
import { refuseNonApprover } from "./approver-guard";

/**
 * `bw privileged-controls approval`: the approver's side of Privileged Controls. Follows the web: an approver is
 * a member of an organization that uses PAM, not a provider user, with Manage on at least one of
 * its collections or the ability to edit all of its items (`hasApproverPrivileges`). Every command
 * refuses anyone else up front, with no SDK call, rather than showing an empty inbox. No command is
 * gated on an admin permission, since an admin without either is not an approver.
 */
export class ApprovalsProgram extends PamBaseProgram {
  command(): Command {
    return new Command("approval")
      .description("Review the access requests you can decide, and the leases you manage.")
      .addCommand(this.inboxCommand())
      .addCommand(this.historyCommand())
      .addCommand(this.managedLeasesCommand());
  }

  /** Runs `run` for an approver only; anyone else gets one clear refusal and no SDK call. */
  private async runApprover(run: (ctx: PamContext) => Promise<Response>): Promise<void> {
    await this.runPam({}, async (ctx) => {
      const refusal = await refuseNonApprover(this.serviceContainer, ctx.userId);
      return refusal ?? (await run(ctx));
    });
  }

  private service(): ApprovalsService {
    return new ApprovalsService(createPamSdkService(this.serviceContainer));
  }

  private async namesFor(options: PamNamesOptions): Promise<PamNames | undefined> {
    return options.names === true
      ? await createPamNameResolver(this.serviceContainer).load()
      : undefined;
  }

  private inboxCommand(): Command {
    const command = new Command("inbox")
      .description("List pending access requests waiting for your decision.")
      .action(async (options: PamNamesOptions) => {
        await this.runApprover(async (ctx) => {
          const rows = await this.service().inbox(ctx.userId);
          const names = await this.namesFor(options);
          return Response.success(
            new ListResponse(rows.map((row) => new ApprovalRowResponse(row, names))),
          );
        });
      });
    addNamesOption(command);
    return addPamHelp(command, {
      notes: [
        "Only approvers can use `bw privileged-controls approval`: members of an organization that uses Privileged Controls who have Manage on one of its collections, or who can edit all items in it (an owner or admin, only where the organization gives them access to all collection items). Anyone else is refused with a message, in every organization, like the web, which hides Approvals from them.",
        "Requests whose window has already ended are not listed.",
      ],
      examples: [
        "bw privileged-controls approval inbox",
        "bw privileged-controls approval inbox --names",
      ],
    });
  }

  private historyCommand(): Command {
    const command = new Command("history")
      .description("List the access requests you can manage that were already decided.")
      .action(async (options: PamNamesOptions) => {
        await this.runApprover(async (ctx) => {
          const rows = await this.service().history(ctx.userId);
          const names = await this.namesFor(options);
          return Response.success(
            new ListResponse(rows.map((row) => new ApprovalRowResponse(row, names))),
          );
        });
      });
    addNamesOption(command);
    return addPamHelp(command, { examples: ["bw privileged-controls approval history"] });
  }

  private managedLeasesCommand(): Command {
    const command = new Command("managed-leases")
      .description("List the live leases produced by requests you can manage.")
      .action(async (options: PamNamesOptions) => {
        await this.runApprover(async (ctx) => {
          const rows = await this.service().managedLeases(ctx.userId);
          const names = await this.namesFor(options);
          return Response.success(
            new ListResponse(rows.map((row) => new ManagedLeaseResponse(row, names))),
          );
        });
      });
    addNamesOption(command);
    return addPamHelp(command, {
      notes: [
        "Derived from the approved requests, since there is no organization-wide lease list. It covers requests you can manage and only leases that are still live.",
      ],
      examples: ["bw privileged-controls approval managed-leases"],
    });
  }
}
