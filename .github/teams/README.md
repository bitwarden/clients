# Team files

BitHub decides which teams must review a pull request. Each team keeps one file here,
`.github/teams/<team>.yml`, where `<team>` is the team's GitHub slug. The file says what the team
owns and when it can skip review. Every owning team must review changes to its files unless a review
rule in its file says otherwise.

While this repository moves from CODEOWNERS to team files, CODEOWNERS still gates reviews, and
BitHub's `compare` check keeps the two in step.

## What a team file holds

- `version: 1`.
- `owns`: quoted globs, relative to the repository root, for the code the team owns. Globs match
  dotfiles, and a glob that starts with `!` excludes paths. The team also owns its own file.
- `review`: the team's review rules, as a list. Optional.

Each review rule has:

- `name`: a name unique in the file, such as `auth-ui`.
- `paths`: quoted globs the rule covers.
- `not_required`: the changes to those paths that don't need the team's review. Required.
- `required`: the changes the team must review even when `not_required` also fits them. Optional.

Write each answer as a list of prose items, one kind of change per item, or as one prose string.

A team that owns paths but never needs to review them writes a rule with `name`, `paths`, and
`skip: true` in place of `not_required` and `required`. The team stays the owner, and BitHub
relieves it on those paths without asking the model.

On each pull request, BitHub reads the team files as they are on the base branch. A model judges the
change to the files a team's rules cover against those rules. A rule allows a change that fits
`not_required` and not `required`. When both fit, or neither does, the team is required. The team is
not required only when every rule covering its files allows the change.

## Changing what a team owns

A team can't change what it owns on its own approval. A pull request that changes a team's `owns`,
or adds, removes or renames a team file, needs the governance team that `.github/bithub.yml` names,
as well as each team that gains or loses paths. A change to only a team's `review` rules needs only
that team.

## What stays required

- A file a team owns that no rule covers needs that team's review. To keep code always reviewed,
  leave it out of your rules' `paths`.
- A rule only applies where its team owns the path. It can't change another team's review.

## Guidance for implementation agents

Claude Code doesn't read this folder. To have your team's agents see your criteria while they write
code, add a Claude Code rule under `.claude/rules/` with the same `paths` as one of your rules, whose
body names your file and the rule. See `.claude/rules/auth-review-guidance.md` for an example.
