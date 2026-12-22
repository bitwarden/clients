# Bitwarden Clients - Claude Code Configuration

## Project Context Files

**Read these files before reviewing to ensure that you fully understand the project and contributing guidelines**

1. `README.md` (read on demand for project overview)
2. `CONTRIBUTING.md` (read on demand for contributing guidelines)
3. @../.github/PULL_REQUEST_TEMPLATE.md

## Critical Rules

- **NEVER** use code regions: If complexity suggests regions, refactor for better readability
- **CRITICAL**: new encryption logic should not be added to this repo.
  - If significant encryption related logic is added or changed, make sure @bitwarden/team-key-management-dev is aware of the PR
- **NEVER** send unencrypted vault data to API services
- **NEVER** commit secrets, credentials, or sensitive information.
- **NEVER** log decrypted data, encryption keys, or PII
  - No vault data in error messages or console logs
- **ALWAYS** Respect configuration files at the root and within each app/library (e.g., `eslint.config.mjs`, `jest.config.js`, `tsconfig.json`).
- **CRITICAL**: Tailwind CSS classes MUST use the `tw-` prefix (e.g., `tw-flex`, `tw-p-4`). Missing prefix means the class is ignored and styling silently breaks. See [.claude/rules/tailwind.md](./rules/tailwind.md) for additional Tailwind rules.

## Mono-Repo Architecture

This repository is organized as a **monorepo** containing multiple applications and libraries. The
main directories are:

- `apps/<client>/` — single-client code (browser, cli, desktop, web). Each app is self-contained.
- `libs/common/` — code shared across **all** clients, including non-Angular (CLI). No Angular APIs here: no `@Injectable`, no `inject()`, no decorators, no template references.
- `libs/angular/` — code shared across Angular clients (browser/desktop/web). Angular APIs allowed.
- Other `libs/*` (e.g. `ui`, `platform`, `key-management`, `vault`) — domain-scoped, follow the same Angular / non-Angular split based on which clients consume them.

When adding new code, place it as deep and as narrow as possible. Promote to a shared `libs/` only when a second client needs it.

**Strict boundaries** must be maintained between apps and libraries. Do not introduce
cross-dependencies that violate the intended modular structure. Always consult and respect the
dependency rules defined in `eslint.config.mjs`, `nx.json`, and other configuration files.

## Verifying Changes

After modifying code, run:

- `npm run lint:fix` — applies ESLint fixes
- `npm run prettier` — formats with Prettier
- `npm run test:types` — type-checks the workspace
- `npm test` — runs Jest. Scope with `npm test -- <path-or-pattern>` when changes are localized.

If any of these fail, fix the underlying issue before reporting the task complete. Do not skip hooks or bypass failures.

## End-to-End Tests

There are two separate suites. Use the tooling for the folder you are working in.

- `e2e/playwright/`: Playwright (TypeScript). Use the `writing-end-to-end-tests` skill.
- `e2e/dotnet/`: .NET (C#, NUnit). See [e2e/dotnet/CLAUDE.md](../e2e/dotnet/CLAUDE.md). Its skills, rules and agent live in `e2e/dotnet/.claude/`. Its skills and `/e2e-dotnet-*` commands load once Claude works with a file there. For the full plan-to-test workflow, run `claude --agent e2e-dotnet-sdet` from `e2e/dotnet/`.

Changes only under `e2e/dotnet/` are verified with `dotnet build` and `dotnet format` from `e2e/dotnet/` instead of the npm checks above, plus `npm run prettier` for any Markdown or JSON touched.

## References

- [Web Clients Architecture](https://contributing.bitwarden.com/architecture/clients)
- [Architectural Decision Records (ADRs)](https://contributing.bitwarden.com/architecture/adr/)
- [Contributing Guide](https://contributing.bitwarden.com/)
- [Web Clients Setup Guide](https://contributing.bitwarden.com/getting-started/clients/)
- [Code Style](https://contributing.bitwarden.com/contributing/code-style/)
- [Security Whitepaper](https://bitwarden.com/help/bitwarden-security-white-paper/)
- [Security Definitions](https://contributing.bitwarden.com/architecture/security/definitions)
