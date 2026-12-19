# The configuration decision rule

Every piece of configuration that enters the .NET suite has exactly one correct **home**. This rule is how any current or future value is classified. Apply it whenever you add, move, or review a config value, and cite the question number that placed it.

## Principle

Every _stored_ configuration value has exactly one home: the place that owns its default and source of truth. The provider chain layers last-wins, and the environment-variable layer sits on top of everything as universal override transport (per-run selection, and secrets delivered from Secrets Manager). **An env-var override never moves a value's home. It only overrides it for one run.**

Two things are deliberately _outside_ the tree:

- **A secret that varies by environment is still a secret**, so its home is the secret store. The per-environment variance is a _keying_ concern in Secrets Manager, never a reason to demote it to a committed env var or JSON value.
- **Derived values have no home.** Anything computed from a stored input (vault/api/identity/seeder URLs derived from `baseUrl`) isn't stored, so it isn't classified. Only the stored input (`baseUrl`) gets a home.

## The litmus test

Ask in order. Stop at the first "yes."

| #   | Question                                                                                                     | Home                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| 1   | Would leaking this value in a public CI log harm us?                                                         | **Secret store**: Secrets Manager, fetched in-process via a `BWS_ACCESS_TOKEN` (CI + local)           |
| 2   | Does it have **no sensible committed default**, so every run must supply it to be meaningful (which target)? | **Environment variable (run-owned)**: injected per run, uncommitted. **Absent means fail explicitly** |
| 3   | Otherwise, it's a stable property of the suite we'd want reviewed in a PR                                    | **`ConfigurationSettings.json`**: committed default, may be overridden per run via env var            |

A `"_"` / `"-"` / `""` placeholder in `ConfigurationSettings.json` means the value is misfiled. It's really a secret or a run-owned env var.

## Applied to today's values

| Value                                                                                                                                            | Home                            | Why / note                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seeder password, Mailosaur / Stripe keys, SSO & org client secrets, SM tokens, account passwords                                                 | **Secret store**                | Q1. Per-env variance handled by keying in SM                                                                                                                                                                                                                                                                                           |
| target inputs: `TARGET_ENVIRONMENT` / `TARGET_BASE_URL`, plus `TARGET_INSTALL_TYPE` / `TARGET_REGION` / `TARGET_CAPABILITIES` for custom targets | **Env var (run-owned)**         | Q2 for the mandatory ones: exactly one of `TARGET_ENVIRONMENT` / `TARGET_BASE_URL`, and `TARGET_INSTALL_TYPE` for a custom target. Absent or both means fail explicitly. `TARGET_REGION` (defaults US) and `TARGET_CAPABILITIES` (defaults none) are optional, custom-target-only overrides. Service URLs are _derived_ from the base. |
| `Browser`, `IsHeadless`                                                                                                                          | **JSON default + env override** | Q3 with override. Committed default. CI overrides via a `Section__Subsection__Key` env var (e.g. `WebSettings__ExecutionSettings__IsHeadless`)                                                                                                                                                                                         |
| `ElementWaitTimeout`, `RetriesOnClick`, `EmailSettings.Provider`                                                                                 | **JSON**                        | Q3. Stable suite behavior                                                                                                                                                                                                                                                                                                              |

## Splitting home #3: base vs. per-project

Home-#3 values live in one of two files: a shared **`ConfigurationSettings.Base.json`** (in `Bitwarden.Core/Configurations/`, linked into every test project's output) or a project's own **`ConfigurationSettings.json`** overlay. Base loads first. The overlay layers on top, so an overlay entry overrides base.

One question places a value:

**Is this setting used by more than one project?**

- **No, only one project has it**: it lives in that project's overlay.
- **Yes, several projects use it**: the default goes in **Base**, once. A project that needs a _different_ value overrides just that line in its own overlay.

### The anti-accretion gate

Base holds defaults for **shared dependencies**: components a test project consumes as a _tool_ to do its work (the web app via `Bitwarden.Web`'s `BrowserFactory`, the API, the Mailosaur email service). Base membership requires **two or more projects actually consuming the block through a shared code path**, not two files that look alike, and never "to avoid a second copy."

- Duplication-avoidance is **not** a valid reason to hoist to base. Similar-looking blocks serving independent purposes stay separate and may diverge.
- A client's own system-under-test config stays with that client's tests: `BrowserSettings`/`CliSettings`/`DesktopSettings` with their single project.
- To move a block to base, name the **second real consumer** that drives it through shared code. If it exists, base is tracking a genuine shared dependency. If it doesn't, it stays.

## Using it in a PR

When adding or moving a config value, cite the question number that placed it. If a value seems to want two homes, you've found a value that needs _splitting_ (e.g. a secret URL = non-secret base + secret token). Split it. Don't compromise the rule.
