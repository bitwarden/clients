> **Scope:** This document describes the desired state for web browser autofill.
>
> **Audience:** Engineers should align their decisions and code generators should align their implementation with the design described within this document.

# The autofill orchestrator

> [!NOTE]
> Companion to [autofill.design.md](../autofill.design.md) — the autofill feature and its policies —
> and [lifecycle/design.md](../lifecycle/design.md) — _when_ a frame is worth engaging. This document
> covers how a fill is carried out safely once it is warranted.

The orchestrator is the single owner of fill execution. Every fill operation must flow through it.
It takes each request, reduces it to a concrete instruction — this cipher, into this target — hands
that to the autofill service, interprets the result, and reports an outcome.

It does not decide _when_ a fill is appropriate. The [monitoring lifecycle](../lifecycle/design.md)
decides that; the orchestrator consumes its decisions and executes them. Coordination is the
lifecycle's concern and execution is the orchestrator's, so the flow has a single source of
sequencing truth.

## Read, then commit

A fill separates into a step that only observes and a step that acts:

- A **read** collects a page's fields. It has no side effects and discloses no vault data, so it is
  safe wherever a frame is engaged.
- A **commit** places a credential. It is the one guarded, effectful step: it confirms the target is
  safe to fill, dispatches the fill, and — only if a credential was actually placed — runs the
  effects it books itself. Effects owned by the surface that asked for the fill, such as copying a
  verification code, are that surface's to run and follow their own rule (see
  [Autofill: Outcomes](../autofill.design.md#outcomes)).

Keeping these apart is load-bearing, not stylistic: every protection a credential needs belongs with
the commit, at the moment the credential is placed, and never with the harmless read. Between the two
sits selection — reducing a request to the single cipher the commit will place (see
[Cipher selection](#cipher-selection)).

## Invariants

The orchestrator exists to uphold the properties below. Each is a security boundary, not an
optimization; the [zero-knowledge model](https://contributing.bitwarden.com/architecture/security/definitions)
is what they protect.

### A credential fills only the tab the user is working in

A commit fills only the active, foreground tab — never a background one. Two layers uphold this. The
[monitoring lifecycle](../lifecycle/design.md) engages only the tab the user is working in, so a
page-load opportunity is aimed at the foreground from the start. The commit then re-verifies
foreground when it fills to ensure fills are user-visible. Re-checking as the credential is placed
keeps it off a tab that was foreground when the fill began but is not when it lands.

Verifying the target is foreground is the **default** for every fill, and exactly one path opts out:
the popup's fill round-trip. When a popout window is focused there is no active content tab for the
check to match, so it names its own target instead. Opting out of the foreground check does not opt
out of attention altogether: like every fill, it reads its target only once the tab is monitoring.
Every other caller-supplied fill is supplied by active-tab controls, and thus stays
foreground-verified.

The opt-out is more than a convention. Two barriers keep it deliberate and contained. Only the
orchestrator can request it; no other part of the extension can. And every use of the single
unverified entry point is flagged for review. Because the check is on-by-default, any _new_ fill path is
foreground-verified unless its author deliberately says otherwise.

### A credential reaches only the origin it was chosen for

> [!NOTE]
> "Origin" here means "the place where something begins". It does not refer to
> [`URL.origin`](https://developer.mozilla.org/en-US/docs/Web/API/URL/origin).

A page-load fill targets the frame that produced the transition, re-resolved live by identity at the
moment of the fill, and proceeds only if that frame still holds the document that reported the
transition and the transition is still within its age bound. A transition can be paused while its tab is away and resolved later; in the interval the
frame may have navigated. A fill carried from a stale snapshot would place a cipher chosen for the
_old_ page into whatever now occupies the frame — a credential handed to the wrong origin.
Re-resolving by live identity and re-validating the document closes that gap. Document identity is
stronger than any comparison of URLs: a reload of the same URL is a different document, and a frame
identifier reused after the extension restarts can name a different document than the one that
reported. If the tab or frame is gone, or the frame holds a different document, the fill is abandoned
rather than redirected: a **denied** outcome, never re-attempted. The document is checked again
after the page's fields are collected, so a navigation during the collect also abandons the fill.

When the browser cannot say which document a frame holds, the attempt is **invalid**: a warning is
logged, and the attempt is read as a denial is. The two differ in what the check found. A denied
attempt verified that the frame holds another document. An invalid attempt could not verify
anything, so the guard was not applied at all, and the warning marks the failure of the guard. A
page-load fill is unprompted and no user is waiting on it, so declining to fill costs little, while
guessing risks the wrong page.

A user-initiated fill acts on the tab the user just used, so its window is far narrower — but not
zero: the tab can navigate between the command and the fill. The commit guards _every_ fill against
this by proceeding only if the live tab at time-of-fill shows the URL the fill targeted. A
user-initiated fill is not raised by a reporting document, so there is no document to re-validate;
the URL is what the user acted on.

### An unprompted fill is held to stricter rules

Every fill tells the autofill service whether the user asked for it. A shortcut, the context menu,
the popup, and the inline menu do. A page load does not, and neither does automated login: an
administrator approved the site, but no user asked for that fill, and it submits. Without a user to
see and correct a wrong guess, the service fills only the fields it is sure of.

A fill that does not say who asked for it counts as unprompted, so a new fill path is held to the
stricter rules until its author says otherwise.

### Each opportunity reaches one conclusion, on its own merits

The orchestrator runs each opportunity to a single conclusion: the fill either lands or is abandoned.
A form still rendering when the fill reaches it looks, momentarily, like a page with nothing to fill.
So when a page-load fill attempt is **absent**, the orchestrator waits a short, tuned interval and
re-attempts it once. A **denied** attempt is never re-attempted: a denial is a decision, and
re-attempting would only run the same guard again. Because the decision to re-attempt is made from the honest
outcome of the attempt, a page fills at most once per opportunity, whether it renders promptly or
slowly.

The re-attempt is internal to executing a single opportunity, so the orchestrator keeps no memory
across opportunities. Each opportunity is judged only on its own merits, and there is no state to leak
or desynchronize between them.

### Cancellation

Every fill that performs collection, except auto-submit, supports cancellation via a cancellation
token. Cancellation is checked periodically until the fill is committed. A cancelled fill reports
**cancelled** to its caller when it has one, which ends the request as a denial does.

Commit is the point of no return. The orchestrator looks for cancellation immediately before it
commits. A fill that has committed is seen through, along with the effects it books.

A fill's cancellation source is usually outside the scope of the orchestrator using a caller-supplied token.
Fills derived from page transition reports embed a cancellation token from their report. The orchestrator
extends these tokens to also cancel if the
[lifecycle of the fill's target completes](../lifecycle/design.md#completing-a-lifecycle).

A page-load fill does not re-attempt once cancelled.

> [!IMPORTANT]
> Among other things, cancellation keeps a fill begun with one account from filling after a
> switch to another. It also prevents fill-after-lock.

### Fills do not race

The orchestrator collects the details it fills rather than acting on details gathered elsewhere, so a
collect is always sequenced with the fill it feeds. The fills and collects that touch a tab are
ordered by [leases](./lease/model.md). A fill holds an exclusive lease on the part of the tab it
targets, from its target to its effects; a collect holds a shared one. A page-load fill targets its
frame, so a newer opportunity for a frame already filling
[cancels](../lifecycle/design.md#completing-an-opportunity) the one in flight and runs once its
execution has ended. A user-initiated fill targets the whole tab, since it fills the tab in one pass,
and preempts the page-load fills in its way. A fill never waits in line behind a fill that does not
rank below it; it is cancelled before it starts. This prevents two fills of the same scope from
interleaving into a double fill or a fill of the wrong page. The inline menu's generated password is
the one fill that brings page details gathered elsewhere.

### Recorded activity reflects a real fill

A fill records the account as recently active — which helps keep the extension unlocked — only when a
credential is actually placed, never on a mere attempt. A page that offers no fillable target cannot,
by asking to be filled, keep the vault unlocked. This bounds what a content script running outside an
isolated world can achieve.

## Cipher selection

The orchestrator, not the service, chooses which cipher a request fills. A page-load fill offers the
cipher the user most recently launched for the site, falling back to the last one used there. A
user-initiated command instead walks a rotation, so pressing the shortcut repeatedly cycles through
the ciphers that fit the page; card and identity requests walk their own rotations. A page-load fill
never advances a rotation — it consistently offers the same preferred cipher — while a command
advances it once a credential is placed, and steps past a cipher that demands re-prompt so the next
command offers the next candidate. Reprompt-protected ciphers are surfaced for confirmation only on a
user-initiated fill, never silently on page load.

## Automated login

Automated login both fills and submits, the highest-stakes fill of all. The orchestrator gives it no
special path: it runs through the same commit as any other fill — including the foreground
verification — so a credential is never submitted into a background tab. What makes a submit
_higher_ stakes, and the per-step host approval that authorizes one, belong to the feature and are
described in [autofill.design.md](../autofill.design.md#automated-login-auto-submit).

## Exercising a fill outside an input method

A fill is normally triggered by an input method. One further entry point exists for testing. The
`collectPageDetailsResponse` message is the contract by which a content script returns collected
page details to the background, and its sender identifies who asked for them. A sender that names a
command routes the message into that command's fill. It lets a test drive a fill directly, without simulating a
particular input method. This isolates the orchestrator from the plumbing that normally triggers it.

## The seam to the autofill service

The orchestrator reaches the page through a single fill operation: given one concrete cipher and one
target, it fills and reports whether it did. That operation makes no selection, targeting, or
foreground decision — the orchestrator supplies the cipher and target and runs the checks above the
seam. Keeping the fill contract this narrow is what lets the invariants live in one place rather than
being re-derived at each entry point. (The autofill service also carries responsibilities that sit
outside this seam; see [autofill.design.md](../autofill.design.md#the-autofill-service).)
