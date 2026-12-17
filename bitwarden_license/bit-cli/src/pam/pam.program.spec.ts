import { Command, program } from "commander";
import { mock } from "jest-mock-extended";

import type { ServiceContainer } from "../service-container";

import { PamProgram } from "./pam.program";

describe("PamProgram", () => {
  const container = mock<ServiceContainer>();

  afterEach(() => {
    (program.commands as Command[]).splice(0, program.commands.length);
  });

  function register(): Command {
    new PamProgram(container).register();
    return program.commands.find((c) => c.name() === "privileged-controls") as Command;
  }

  it("adds `privileged-controls` to the root program", () => {
    new PamProgram(container).register();

    expect(program.commands.map((c) => c.name())).toContain("privileged-controls");
  });

  it("answers to the short alias `pc`", () => {
    expect(register().aliases()).toEqual(["pc"]);
  });

  it("describes the command for --help", () => {
    expect(register().description()).toContain("Privileged Controls");
  });

  it("mounts the request group with its verbs", () => {
    const request = register().commands.find((c) => c.name() === "request") as Command;

    expect(request.commands.map((c) => c.name())).toEqual([
      "status",
      "create",
      "list",
      "get",
      "activate",
      "cancel",
    ]);
  });

  it("mounts status and collections", () => {
    expect(register().commands.map((c) => c.name())).toEqual(
      expect.arrayContaining(["status", "collections"]),
    );
  });

  it("mounts the approval group with its verbs", () => {
    const approval = register().commands.find((c) => c.name() === "approval") as Command;

    expect(approval.commands.map((c) => c.name())).toEqual([
      "inbox",
      "history",
      "approve",
      "deny",
      "withdraw",
      "revoke-lease",
      "managed-leases",
    ]);
  });
});
