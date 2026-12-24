# .NET end-to-end tests

This folder will hold the .NET (C#, NUnit) end-to-end tests that are moving here from the
`bitwarden/test` repository. The Playwright suite is in `../playwright`.

Nothing here runs yet. The first test arrives in a follow-up PR.

## Claude Code

The skills, rules, references and agent for this suite live in `.claude/`, with guidance in
`CLAUDE.md`.

- Skills, `/e2e-dotnet-*` commands and rules 03, 05 and 08 load once Claude works with a file in
  this folder, whether it was started from the repo root or from here. The other rules load when
  Claude works with a C# file that matches their `paths:`.
- For the full plan-to-test workflow, start the agent from this folder:
  `claude --agent e2e-dotnet-sdet`. Claude Code only finds the agent when started here.
- Claude Code reads shared settings only from the folder it starts in, so `.claude/settings.json`
  here repeats the repo-root settings Claude needs (attribution, plugin marketplace). Keep the two
  in sync.
