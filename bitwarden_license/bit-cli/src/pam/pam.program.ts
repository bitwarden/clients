import { Command, program } from "commander";

import { BaseProgram } from "@bitwarden/cli/base-program";

import { ServiceContainer } from "../service-container";

import { registerApprovals } from "./approvals";
import { registerConnectors } from "./connectors";
import { registerRequests } from "./requests";
import { registerRotation } from "./rotation";
import { registerRules } from "./rules";
import { registerStatus } from "./status";
import { registerTargets } from "./targets";

/**
 * Defines `bw privileged-controls` and mounts every group on it. A group is mounted by one fixed
 * `register<Group>(pam, container)` function exported from its `index.ts`, and each group adds its
 * line to `groupRegistrations` when it lands.
 */
export class PamProgram extends BaseProgram {
  constructor(protected serviceContainer: ServiceContainer) {
    super(serviceContainer);
  }

  register() {
    program.addCommand(this.pamCommand());
  }

  private pamCommand(): Command {
    const pam = new Command("privileged-controls")
      .alias("pc")
      .description(
        "Manage Privileged Controls: access requests, leases, approvals, access rules, access connectors, target systems and credential rotation.",
      );

    for (const registerGroup of groupRegistrations) {
      registerGroup(pam, this.serviceContainer);
    }

    return pam;
  }
}

type GroupRegistration = (pam: Command, serviceContainer: ServiceContainer) => void;

const groupRegistrations: GroupRegistration[] = [
  registerRequests,
  registerApprovals,
  registerRules,
  registerConnectors,
  registerTargets,
  registerRotation,
  registerStatus,
];
