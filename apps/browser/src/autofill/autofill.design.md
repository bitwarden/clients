> **Scope:** This document describes the desired state for web browser autofill.
>
> **Audience:** Engineers should align their decisions and code generators should align their implementation with the design described within this document.

# Autofill

> [!WARNING]
> This document is **correct but incomplete**. Autofill
> has many other surfaces that this document does not yet cover.

## Autofill and the monitoring lifecycle

Autofill and the monitoring lifecycle are separate concerns. The
[monitoring lifecycle](./lifecycle/design.md) decides _when a frame is worth engaging_ — it
reconciles the page, account, extension, and tab lifecycles and, when a page transition resolves,
surfaces an **opportunity**: this frame has reached a point where a fill _may_ be appropriate.
Autofill decides _whether and how to fill_. The [orchestrator](./orchestration/design.md) coordinates
the fill action, including resolving concurrent autofill requests. It decides which contexts are
targeted, how autofill operations are sequenced, and secures the autofill workflow at large.

One rule spans every fill: autofill fills only the **hot** tab — the active tab of the _focused_
window (see the
[tab lifecycle](./lifecycle/design.md#the-tab-lifecycle)) — and never a background or unfocused one.
The lifecycle carries this for page loads, surfacing an opportunity only when the tab is hot and
buffering it otherwise; a user-initiated fill acts on the active tab the user just used, which is
hot by construction. Either way a fill lands where the user is looking, never on a background
or background-window tab.

## Autofill on page load

Autofill on page load is the response to a resolved page transition. When the lifecycle surfaces the
opportunity, autofill applies its policy before it commits a fill:

- **The autofill-on-page-load setting must be enabled.** It is off by default, and a user who has not
  opted in gets no page-load fill even on a hot, monitored frame. The monitoring lifecycle
  gates the _autofiller's injection_ on this same setting, but an already-injected autofiller is not
  re-evaluated when the setting changes — it keeps reporting transitions until the extension logs out or
  context loss ends it — so this fill-time check, not the injection-time gate, is what enforces the setting when a
  user toggles it off mid-session.
- **The transition's account must be the active account, and that account must be unlocked.** Each
  transition is attributed to the account that is active when the background receives it. An
  opportunity from one account never fills for another, even when it resolves after a switch. A
  page-load fill raises no unlock prompt: an opportunity that resolves while the active account is
  locked is refused. A lock or switch after the opportunity resolves
  [retires](./lifecycle/design.md#retiring-an-opportunity) it.
- **A cipher must match the frame's page.** Autofill reads the frame to learn its fields and selects
  the cipher saved for its URL; with no match there is nothing to fill and the opportunity is
  discarded.
- **The frame's trust must permit filling.** A page-load fill into an untrusted iframe is refused as
  a policy decision, and not re-attempted.

The opportunity is per frame, so simultaneous page loads across frames are decided independently.
Once policy permits, the fill is carried out by the [orchestrator](./orchestration/design.md).

A page-load fill targets **the frame that produced the transition**, resolved live, by identity, at the
moment of the fill. It must not use a snapshot carried from when the transition was reported.
This distinction is a security boundary. A transition can be buffered (see the
[tab lifecycle](./lifecycle/design.md#buffering-transitions)). Between report and fill, the frame may
have navigated. Filling from the transition's stale snapshot would put a cipher chosen for the _old_
page into whatever page now occupies that frame — a credential handed to the wrong origin.
Targeting the frame by its live identity and validating that it still holds the document that
reported the transition keeps a buffered-then-resolved transition from filling the wrong page.

## Automated login (auto-submit)

Automated login extends autofill with form submission logic. On identity-provider hosts an enterprise
administrator has approved, it carries the user through a multi-step sign-in without their intervention.
Filling and submitting are different stakes: a fill places a credential where the user can see it and
decide whether to send it, while a submit sends it. So the cost of acting on the wrong page rises from
a credential _shown_ to the wrong origin to a credential _transmitted_ to it. Automated login is gated
more tightly than any other fill to match.

Two constraints carry that weight. First, automated login runs only where policy permits: the
approved host set is administrator-configured and approval is re-checked at every
step rather than once at the start. A redirect can carry a frame off an approved host mid-login, so
the check that governs an action is the one taken at the moment of that action, not at injection.
Second, a frame is never trusted to declare itself part of an automated login. The frame
contributes only _timing_. It reports that its current step has rendered and is ready to be acted on.
Which frames are running the workflow is decided by trusted code from policy.

The autosubmit code is susceptible to wrong-page fill hazards. Submit actions can change the URL
being filled, and fills happen at machine-speed. Per-step host approval means a credential is
submitted only into a frame that still resolves to an approved host at the step that submits it.
Beyond that gate, automated login obeys the rules every fill obeys, including the foreground
verification that keeps a submit off a background tab.

An administrator approved the host, but no user asked for this fill, and a submit sends what was filled
before anyone sees it. When [field scoring](./field-scoring/design.md) chooses the fields, automated
login therefore writes only to a field that wants a login with a probability of at least 0.7, and
never fills a new password. If no login field is filled, nothing is submitted. Autofill on page load
follows the same rule.

## Outcomes

Every fill attempt reports one of three outcomes:

- **Filled** — a credential reached the page and was placed.
- **Absent** — nothing was placed and nothing was refused: no field took the cipher. This is an
  ordinary result. A page that carries no fields for the chosen cipher reaches it, as does one whose
  frames report no fields at all.
- **Denied** — the attempt never reached the page, because a fill invariant did not hold. Often, denied
  attempts occur because the request was invalidated by a navigation event. Denial can also occur due
  to a policy control (the request is not permitted) or a failed security check.

Absent and denied outcomes are both forms of fill-failure. Their distinguishing feature is whether
autofill operations should terminate or continue. A denied response terminates the request. An
absent response may mitigate the failure (say, by copying a TOTP code).

### Reading an outcome

When a fill attempt uses a credential featuring a TOTP code, the current value of the code may be
included in the response. Releasing the code follows the user's auto-copy preference and their
entitlement to verification codes for that cipher. A denial forbids the release of a TOTP.

> [!IMPORTANT]
> Autofill performs TOTP fill operations onto the page. The outcome of a fill should not be
> used to perform a secondary fill operation. It is permitted, however, to copy the code into
> a different structure, such as the system clipboard,
> [as governed by our security principles](https://contributing.bitwarden.com/architecture/security/principles/).

## The autofill service

The autofill service's **fill operation** is a narrow primitive: given a concrete cipher and a
target, it fills and reports whether it did. It makes no selection, targeting, or foreground
decision. The [orchestrator](./orchestration/design.md) chooses the cipher, verifies the tab the
user is working in, and sequences the collect with other autofill operations. Keeping the
fill contract narrow lets autofill's fill invariants live in one place rather than being
re-derived at every entry point.

The service chooses **which fields of the page** take the cipher's values, in this order:

1. If a Fill Assist rule names fields of the frame, only those are filled.
2. Custom fields go to the fields they name. Nothing else is written there.
3. The other values go to the fields that match them. With the feature flag `autofill-field-scoring`
   on, [field scoring](./field-scoring/design.md#how-autofill-uses-it) finds these for logins, cards
   and identities. With it off, and always for SSH keys, the service compares each field's attributes
   with lists of known names.

Which fields may be written at all, and how a value is formatted, does not depend on the flag, with
two exceptions:

- With it on, field scoring never chooses a field that the user cannot see. With it off, a login's
  username may go in a hidden email or phone field of the password's form.
- With it on, a dropdown of states or countries without the short code is tried with the item's own
  value.

The service applies **policy** during fill operations. This includes enforcing enterprise policy,
reading a user's settings, and checking whether licensing entitlements permit an action.

The service also carries broader autofill responsibilities that sit outside the fill operation,
including injecting the content scripts, driving the reprompt popout, and event and TOTP handling.
None of them places a credential: the fill operation is the service's only hand in that, and
selection and coordination are the orchestrator's.
