import { spawnSync } from "child_process";
import { readFileSync } from "fs";
import { resolve } from "path";

import { parse } from "yaml";

/**
 * Structural tests for .github/workflows/ci-cd.yml ("Class CI/CD").
 *
 * Change A1 removed the `deploy` job ("Deployment placeholder"). These tests pin the
 * workflow's job graph so that removal stays complete and nothing else drifts.
 */

type YamlMap = Record<string, unknown>;

const WORKFLOW_PATH = resolve(__dirname, "workflows", "ci-cd.yml");
const GATE_JOB_ID = "ci";
const GATE_NEEDS = ["quality", "tests", "builds", "desktop", "docker"];
const EXPECTED_JOB_IDS = [...GATE_NEEDS, GATE_JOB_ID];
const DEPLOY_PATTERN = /deploy/i;

function isMap(value: unknown): value is YamlMap {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function expectMap(value: unknown, label: string): YamlMap {
  if (!isMap(value)) {
    throw new Error(`${label} must be a YAML mapping, got ${JSON.stringify(value)}`);
  }
  return value;
}

/** GitHub accepts several keys (`needs`, `branches`) as either one string or a list of strings. */
function toStringList(value: unknown, label: string): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    const items: unknown[] = value;
    return items.map((item) => {
      if (typeof item !== "string") {
        throw new Error(`${label} must contain only strings, got ${JSON.stringify(item)}`);
      }
      return item;
    });
  }
  throw new Error(`${label} must be a string or a list of strings, got ${JSON.stringify(value)}`);
}

function needsOf(job: YamlMap, jobId: string): string[] {
  return toStringList(job["needs"], `jobs.${jobId}.needs`);
}

function stepNamesOf(job: YamlMap, jobId: string): string[] {
  const steps = job["steps"];
  if (steps === undefined) {
    return [];
  }
  if (!Array.isArray(steps)) {
    throw new Error(`jobs.${jobId}.steps must be a list`);
  }
  const items: unknown[] = steps;
  return items.flatMap((step, index) => {
    const name = expectMap(step, `jobs.${jobId}.steps[${index}]`)["name"];
    return typeof name === "string" ? [name] : [];
  });
}

function loadWorkflow(): YamlMap {
  // `parse` throws on syntax errors and on duplicate keys (e.g. a job id defined twice).
  return expectMap(parse(readFileSync(WORKFLOW_PATH, "utf8")), "workflow root");
}

describe("Class CI/CD workflow (.github/workflows/ci-cd.yml)", () => {
  let workflow: YamlMap;
  let jobs: YamlMap;
  let jobEntries: Array<[string, YamlMap]>;

  beforeAll(() => {
    workflow = loadWorkflow();
    jobs = expectMap(workflow["jobs"], "jobs");
    jobEntries = Object.entries(jobs).map(([id, job]): [string, YamlMap] => [
      id,
      expectMap(job, `jobs.${id}`),
    ]);
  });

  // Requirement 1: the file parses as valid YAML with a top-level `jobs` map.
  it("parses as YAML with a top-level jobs mapping", () => {
    expect(loadWorkflow).not.toThrow();
    expect(isMap(workflow["jobs"])).toBe(true);
    expect(Object.keys(jobs).length).toBeGreaterThan(0);
  });

  // Requirement 2: no job has the id `deploy`.
  it("has no job with the id deploy", () => {
    expect(Object.keys(jobs)).not.toContain("deploy");
  });

  // Requirement 2: no job name or step name mentions deployment.
  it("has no job or step name that mentions deployment", () => {
    const checkedNames: string[] = [];
    const offending: string[] = [];

    for (const [id, job] of jobEntries) {
      const jobName = job["name"];
      if (typeof jobName === "string") {
        checkedNames.push(jobName);
        if (DEPLOY_PATTERN.test(jobName)) {
          offending.push(`jobs.${id}.name: ${jobName}`);
        }
      }
      for (const stepName of stepNamesOf(job, id)) {
        checkedNames.push(stepName);
        if (DEPLOY_PATTERN.test(stepName)) {
          offending.push(`jobs.${id} step: ${stepName}`);
        }
      }
    }

    // Guard against passing vacuously if names stop being read.
    expect(checkedNames).toContain("Class CI gate");
    expect(checkedNames).toContain("Check job results");
    expect(offending).toEqual([]);
  });

  // Requirements 3 and 4: `needs` is read correctly in both of the forms GitHub accepts.
  it("reads needs written as a single string or as a list", () => {
    expect(needsOf({ needs: "deploy" }, "fixture")).toEqual(["deploy"]);
    expect(needsOf({ needs: ["ci", "deploy"] }, "fixture")).toEqual(["ci", "deploy"]);
    expect(needsOf({}, "fixture")).toEqual([]);
    expect(() => needsOf({ needs: [42] }, "fixture")).toThrow("only strings");
    expect(() => needsOf({ needs: { job: "ci" } }, "fixture")).toThrow("string or a list");
  });

  // Requirement 3: no job lists `deploy` in its `needs`.
  it("has no job that needs deploy", () => {
    const dependents = jobEntries
      .filter(([id, job]) => needsOf(job, id).includes("deploy"))
      .map(([id]) => id);

    expect(dependents).toEqual([]);
  });

  // Requirement 4: every job id named in any `needs` exists in `jobs`.
  it("has no dangling needs references", () => {
    const jobIds = new Set(Object.keys(jobs));
    const dangling = jobEntries.flatMap(([id, job]) =>
      needsOf(job, id)
        .filter((need) => !jobIds.has(need))
        .map((need) => `${id} -> ${need}`),
    );

    expect(dangling).toEqual([]);
  });

  // Requirement 5: gate job `ci` exists, runs with `if: always()`, needs exactly the five jobs.
  it("keeps the Class CI gate job wired to every other job", () => {
    expect(Object.keys(jobs)).toContain(GATE_JOB_ID);
    const gate = expectMap(jobs[GATE_JOB_ID], `jobs.${GATE_JOB_ID}`);

    expect(gate["name"]).toBe("Class CI gate");
    expect(gate["if"]).toBe("always()");
    // Order-insensitive, but sorting keeps duplicates, so a repeated entry still fails.
    expect([...needsOf(gate, GATE_JOB_ID)].sort()).toEqual([...GATE_NEEDS].sort());
  });

  // Requirement 6: exactly quality, tests, builds, desktop, docker and ci exist; no other jobs.
  it("contains exactly the expected jobs", () => {
    expect(Object.keys(jobs).sort()).toEqual([...EXPECTED_JOB_IDS].sort());
  });

  // Requirement 7: the workflow is named "Class CI/CD".
  it("is named Class CI/CD", () => {
    expect(workflow["name"]).toBe("Class CI/CD");
  });

  // Requirement 7: triggers are push and pull_request on main, plus workflow_dispatch.
  it("triggers on push and pull_request to main, plus workflow_dispatch", () => {
    // YAML 1.2 (the `yaml` default) keeps the `on` key a string; YAML 1.1 would read it as `true`.
    const triggers = expectMap(workflow["on"], "on");

    expect(Object.keys(triggers).sort()).toEqual(["pull_request", "push", "workflow_dispatch"]);

    const push = expectMap(triggers["push"], "on.push");
    const pullRequest = expectMap(triggers["pull_request"], "on.pull_request");
    expect(toStringList(push["branches"], "on.push.branches")).toEqual(["main"]);
    expect(toStringList(pullRequest["branches"], "on.pull_request.branches")).toEqual(["main"]);
  });
});

// Behaviour of the gate's jq expression, read from the workflow so a weakened expression fails here.
describe("Class CI gate expression", () => {
  const GATE_STEP_NAME = "Check job results";

  function gateExpression(): string {
    const jobs = expectMap(loadWorkflow()["jobs"], "jobs");
    const gate = expectMap(jobs[GATE_JOB_ID], `jobs.${GATE_JOB_ID}`);
    const steps: unknown = gate["steps"];
    if (!Array.isArray(steps)) {
      throw new Error(`jobs.${GATE_JOB_ID}.steps must be a list`);
    }
    const items: unknown[] = steps;
    const step = items
      .map((item, index) => expectMap(item, `jobs.${GATE_JOB_ID}.steps[${index}]`))
      .find((candidate) => candidate["name"] === GATE_STEP_NAME);
    const run = step?.["run"];
    const match = typeof run === "string" ? /jq -e '([^']+)'/.exec(run) : null;
    if (match === null) {
      throw new Error(`"${GATE_STEP_NAME}" no longer runs \`jq -e '<expression>'\``);
    }
    return match[1];
  }

  /** Runs the gate expression against a `toJSON(needs)`-shaped input and returns jq's exit code. */
  function runGate(results: Record<string, string>): number | null {
    const needs = Object.fromEntries(
      Object.entries(results).map(([job, result]) => [job, { result, outputs: {} }]),
    );
    const proc = spawnSync("jq", ["-e", gateExpression()], { input: JSON.stringify(needs) });
    if (proc.error) {
      throw new Error(`jq is required for this test: ${proc.error.message}`);
    }
    return proc.status;
  }

  const allSuccess = Object.fromEntries(GATE_NEEDS.map((job) => [job, "success"]));

  it("exits 0 when all five jobs succeed", () => {
    expect(runGate(allSuccess)).toBe(0);
  });

  it.each(["failure", "cancelled", "skipped"])(
    "exits non-zero when any one job is %s",
    (result) => {
      for (const job of GATE_NEEDS) {
        expect(runGate({ ...allSuccess, [job]: result })).not.toBe(0);
      }
    },
  );
});
