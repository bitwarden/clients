# Team review configuration files

BitHub decides which teams must review a pull request. Each team keeps one team review
configuration file here, `.github/teams/<team>.yml`, where `<team>` is the team's GitHub slug. The
file says what the team owns and how it reviews changes to it. Every owning team must review changes
to its files unless a review rule in its file says otherwise.

While this repository moves from CODEOWNERS to team review configuration files, CODEOWNERS still
gates reviews.

## What a team review configuration file holds

- `version: 1`.
- `owns`: quoted globs, relative to the repository root, for the code the team owns. Globs match
  dotfiles, and a glob that starts with `!` excludes paths. The team also owns its own file.
- `review`: the team's review rules, as a list. Optional.

A review rule applies to a file when the file's path matches the rule's `paths`, and the team owns
the file. Each review rule has a `name`, unique in the file, such as `auth-ui`, and `paths`. There
are two kinds:

- **A conditional rule** has `not_required`, the changes the team doesn't need to review, and
  optionally `required`, the changes the team must review even when `not_required` also fits them.
  Write each as a list of prose items, one kind of change per item, or as one prose string.
- **An exemption rule** has `exempt: true` in place of `not_required` and `required`. The team stays
  the owner, and never needs to review the files the rule applies to.

## How BitHub decides

On each pull request, BitHub reads the team review configuration files as they are on the base
branch. Each owner of each changed file is in one of three states:

- **Unconditional**: no review rule applies, so the team must review the file.
- **Conditional**: a conditional rule applies, so the skill assesses whether the change fits the
  rule's items. When both `not_required` and `required` fit, or neither does, the team is required.
- **Exempt**: only exemption rules apply, so the team doesn't need to review the file.

A team that must review any file unconditionally isn't assessed, because it reviews anyway.

## Changing what a team owns

A change to a team's file needs that team's approval, like a change to any code it owns.

## What stays required

- A file a team owns that no review rule applies to needs that team's review. To keep code always
  reviewed, leave it out of your rules' `paths`.
- A rule only applies where its team owns the path. It can't change another team's review.

## Guidance for implementation agents

Claude Code doesn't read this folder. To have your team's agents see your criteria while they write
code, add a Claude Code rule under `.claude/rules/` with the same `paths` as one of your rules, whose
body names your file and the rule. See `.claude/rules/auth-review-guidance.md` for an example.
