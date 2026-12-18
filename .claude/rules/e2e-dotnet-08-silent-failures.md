---
paths: ["e2e/dotnet/**"]
---

# False Passes and Hidden Errors

These rules cover two problems. A false pass is a test that is green while the feature is broken. A hidden error is code that catches a failure and carries on as if it worked. They apply to everything in the .NET suite: tests, page objects, helpers, and tools. They expand Core Principle 5 in `e2e/dotnet/CLAUDE.md`. PR numbers below refer to `bitwarden/test`.

The test for every check: **if the feature under test were broken, would this test fail?** If not, the check is a finding.

## Checks that can't fail

1. **Absence checked too early or with too short a wait.** A check that something is not there passes whenever the lookup gives up first.
   - PR #3442: `Assert.That(page.AtRiskPassword_Link, Is.Null)`. The link uses `Browser.GetPotentiallyHiddenElement`, which waits 2 seconds and returns `null`, so the test also passes when at-risk detection is broken or slow.
   - PR #3488: after a CLI deny, the test checks the fingerprint is still shown. The browser only learns about the deny on its next check-in, so the fingerprint is there whether the deny worked or not.
   - Fix: wait for the real end state first, or give the absence check a wait as long as the slowest normal case. Prefer asserting something that is present after the action.

2. **An earlier step already guarantees the result, or the action never ran.**
   - PR #3484: `Submit()` already waits for the login-success URL, so asserting success afterward can't fail.
   - PR #3484: nothing is filled or submitted, then the test asserts the fields are empty and no notification appeared.
   - PR #3483: the Create account button is still on screen for a moment after a successful signup, so asserting it is displayed passes either way.
   - Fix: assert on the outcome the action produces, such as stored values, member status, or the next page.

3. **The test gets the same result either way.** Both paths the test is meant to tell apart produce the same visible result.
   - PR #3484: on `iframe-login`, the stored rule and the built-in fill logic fill the same fields, so "rules off" and "rules on" look the same.
   - Fix: use data or a page where the two paths give different results, and assert on the difference.

4. **Setup that is never confirmed.** A test proves a filter or removal works, but never checks that the items it should remove were there to begin with.
   - PR #3462: decoy vault items are seeded but never confirmed visible before the filter runs. If the vault hasn't loaded them yet, they're missing either way, and the test passes with a broken filter.
   - Fix: wait for the starting state before the action, such as waiting until the decoys are visible. If they never appear, the wait times out and the test fails.

5. **A comment or test name promises a check the test doesn't make.**
   - PR #3483: a comment says no verification email was sent, but nothing checks it.
   - Fix: add the check, or remove the claim.

## Errors that get hidden

6. **A catch that logs or returns a default, then carries on.**
   - PR #3152: a failed request returns `null`, the tool stops fetching pages early, and it still exits 0 with half the data.
   - PR #3459: every CSV column is `Optional = true`, so a missing column reads as empty and the check passes.
   - A helper that checks whether something is on screen, catches every error, and returns `false` has the same problem when a test asserts `Is.False` on it: a crashed browser or a bad locator looks like "not there". Catch only `WebDriverTimeoutException`, as `GetPotentiallyHiddenElement` does.
   - Fix: let the error throw, or return something the caller must check.

## Patterns to check line by line

- `!RowExists`, `Is.False` on `FilterOptionExists`, or `GetPotentiallyHiddenElement` right after an action. They read once and pass while the list is loading (PR #3540).
- A child asserted absent without asserting its parent is present (PR #3500).
- An assert on a helper built on `Wait.Until`, or on what the previous line already waited for. It can only be true (PR #3511, #3616).
- `GoToPage<T>()` after setting filters or toggles. It reloads and discards them (PR #3506).
- `IsPresent(() => ...)` as a try-wrapper, or a discarded `IsPresent` result (PR #3156, #3511).

For every `Is.False`, `Is.Null`, `IsAbsent`, or `!Exists` in the diff, name the positive check before it. If there is none, it is a finding.

## How serious is it

_This section and the next apply when reviewing a PR, not when writing code._

Only Critical and Important findings need fixing before merge. Everything else is Suggested.

- **Critical:** the check can never fail. No timing or data condition would make it fail.
- **Important:** the check can fail, but a realistic condition makes it pass wrongly, such as a slow environment, a timing gap, or missing seed data. Also use Important when a shared helper hides errors for many tests.
- **Suggested (non-blocking):** anything else, such as a comment that overstates what a test checks or cleanup that only logs. Mark it as non-blocking or leave it out.

## How to write the comment

Use plain, simple English. In two or three short sentences, say what passes when it shouldn't, why, and what to check instead. Skip jargon.
