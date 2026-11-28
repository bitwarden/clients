# Review rules

BitHub decides which teams must review a pull request. CODEOWNERS says who owns each file, and every
owning team must review changes to its files unless a review rule here says otherwise.

Each team keeps its review rules in one file, `.github/review/<team>.yml`, where `<team>` is the
team's GitHub slug as CODEOWNERS names it. CODEOWNERS gives each file to its team, so only that team
approves changes to its rules.

## What a review rule is

A team's file holds a list of rules. Each rule has:

- `name`: a name unique in the file, such as `auth-ui`.
- `paths`: quoted globs relative to the repository root. Globs match dotfiles.
- `not_required`: the changes to those paths that don't need the team's review. Required.
- `required`: the changes the team must review even when `not_required` also fits them. Optional.

Write each answer as a list of prose items, one kind of change per item, or as one prose string.

A team that owns paths but never needs to review them writes a rule with `name`, `paths`, and
`review: never` in place of `not_required` and `required`. The team stays the owner, and BitHub
relieves it on those paths without asking the model.

On each pull request, BitHub reads the rules as they are on the base branch. A model judges the
change to the files a team's rules cover against those rules. A rule allows a change that fits
`not_required` and not `required`. When both fit, or neither does, the team is required. The team
is not required only when every rule covering its files allows the change.

## What stays required

- A file no rule covers needs its owning team's review, as CODEOWNERS says. To keep code always
  reviewed, leave it out of your rules' `paths`.
- A rule only applies where its team owns the path in CODEOWNERS. It can't change another team's
  review.

## Guidance for implementation agents

Claude Code doesn't read this folder. To have your team's agents see your criteria while they write
code, add a Claude Code rule under `.claude/rules/` with the same `paths` as one of your rules, whose
body names your file and the rule. See `.claude/rules/auth-review-guidance.md` for an example.
