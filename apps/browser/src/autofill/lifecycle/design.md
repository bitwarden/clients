> **Scope:** This document describes the desired state for web browser autofill.
>
> **Audience:** Engineers should align their decisions and code generators should align their implementation with the design described within this document.

# Autofill monitoring lifecycle

Bitwarden's autofill content scripts are injected into every page a user visits. They examine form fields, observe DOM mutations, position the inline menu, and surface notifications. That examination is valuable when the user has reason to want it, and inert work otherwise. The autofill monitoring lifecycle governs which sensors are live in each frame and signals when a lifecycle transitions.

## Background

Autofill runs inside an environment shaped by four lifecycles it observes but does not own:

- **The page lifecycle** — a page loads, then navigates. Within a single-page app a navigation swaps content without reloading the document, so a content script, once injected, persists across many navigations.
- **The account lifecycle** — an account logs in, locks and unlocks, and logs out. Examination is warranted only while an account is logged in: it should begin at login and stop at logout.
- **The extension lifecycle** — the extension process starts and stops. Firefox runs Manifest V2 with a persistent background page; Chrome runs Manifest V3, whose background is a service worker the browser terminates and restarts at will. In-memory background state is therefore durable on Firefox but ephemeral on Chrome, where it must be reconstructed on each restart.
- **The tab lifecycle** — a browser holds many open tabs, but the user views one at a time, switching among tabs and among windows. Each window has exactly one active tab; the rest sit behind it until the user returns to them.

These four are out of autofill's control; autofill must align its own behavior with them. The obstacle is that a content script, once injected, cannot be unloaded — only extension context loss, such as a navigation or page refresh, removes it. Refreshing is not an option, as it could lose the user's in-progress work, and navigation cannot be relied upon within single-page apps. So examination cannot be governed by injecting and unloading content scripts; it must be toggled in place as the lifecycles above demand.

## Architecture

Autofill's in-scope concern is the **monitoring lifecycle** — when autofill is actively engaged with a page. This work lives entirely in content scripts and is directed at the page: each frame observes the page through [sensors](../content/monitoring/model.md), started and stopped by its monitor. Fill targeting examines fields and guards overlay integrity, navigation watches for loads and navigations, and activity watches for user input.

The autofill lifecycle module owns this lifecycle. It sends each frame its enabled set as the account lifecycle crosses the logged-in boundary, as the user's active tab changes, and as the autofill-on-page-load setting changes, and it sends them again after a Manifest V3 restart. The active-tab transitions it acts on are mediated by gates that impose deliberate entry and exit delays — a structural feature of the design, even as the specific delays remain tuned values outside it. Page-transition and activity reports flow to it, and it reconciles them against the account, extension, and tab lifecycles to decide what they warrant. It does not perform autofill itself: it emits a reconciled event, and the autofill machinery acts on it. The sensors stay simple: they examine and report, and each frame's monitor only brings them into line with the enabled set.

Knowing which frames exist is one of the module's responsibilities. Every injected frame is a content script the module can address, and that knowledge is what protocol commands are sent to and what tells the module when a buffered transition can no longer be honored — when a frame is gone, a transition still waiting on it is dropped.

A content script's life has two scopes:

- _Monitoring_ is the active and reversible scope — each sensor runs while it is live in the frame, and discards its sensor-scoped state when it stops. Fill targeting's resources (observers, cached field maps, integrity-check timers) exist only while it is live.
- _Disposal_ is the terminal scope — it removes injected DOM, nulls iframes, and tears down the rest of the graph.

Monitoring may be entered and exited many times during a single content script's life, absorbing every on-demand toggle. Disposal happens exactly once, at the end, and is irreversible, and it begins by stopping every live sensor. [`content/monitoring/model.md`](../content/monitoring/model.md) defines sensors, the monitor, and both scopes.

UI concerns are deliberately _outside_ the monitoring scope. They are part of the always-on UI plane, not the examination system. Their interaction with monitoring is one-directional: they read fill targeting's caches while it is live, and find empty state when it is not. Empty state is a valid outcome at every UI consumer; the absence of fill-targeting data is itself the gate that keeps the UI inert.

## The tab lifecycle

The browser reports the following facts about attention:

- which tab is active **in each window**, and
- which window is focused.

Autofill reads both, and they play different roles. **Fill targeting** follows tab attention: it is live in a window's active tab whether or not that window is focused, so alt-tabbing between two windows won't flap it. **Filling** requires window attention too: a fill lands only on the active tab of the _focused_ window.

Autofill does not act on these raw facts directly. It maintains a state machine over them, using a _thermal_ model to represent monitoring levels. **Frozen** is the state of every tab while the extension is logged out: no sensor is enabled and no tab fills, whatever its activity. The states below all presuppose that the extension is logged in, and [Event transitions](#event-transitions) defines what moves a tab between them:

- **Cold** — a logged-in tab the user is not working in. Fill targeting is not live, and the tab holds none of its sensor-scoped state. Once a tab has reached cold by a transition, navigation may be live. A page transition reported on a cold tab is buffered (see [Buffering transitions](#buffering-transitions)).
- **Warm-up** — a just-activated tab, settling. It has become its window's active tab but has not yet been active long enough to settle, so fill targeting is not live. Activity is live, watching for the user's input, which in the focused window settles the tab to hot at once.
- **Warm** — the active tab of an **unfocused** window. Fill targeting is live — the user may return to that window — but it never fills, because the user is not looking at it. The user may be in another window or another application. A page transition reported on a warm tab is buffered (see [Buffering transitions](#buffering-transitions)).
- **Hot** — the active tab of the **focused** window. Fill targeting is live, and it is the only state that fills, so a fill lands where the user is actually looking.
- **Cool-down** — a tab that was hot and the user has just left. Fill targeting stays live briefly, so a quick return finds it already in flight, but the tab is no longer hot, so nothing fills there.

Fill targeting is therefore live while a tab is warm, hot, or cooling down, and only then. [Triggers](#triggers) gives every state's enabled set. Filling happens only while a tab is hot.

```mermaid
stateDiagram-v2
    [*] --> Frozen
    Frozen --> Thawed: login
    Thawed --> Frozen: logout

    state Thawed {
        [*] --> Cold
        Cold --> WarmUp: activate
        WarmUp --> Hot: settle (focused) / interact (focused) / command
        WarmUp --> Warm: settle (unfocused)
        WarmUp --> Cold: deactivate
        Warm --> Hot: focus
        Warm --> Cold: deactivate
        Hot --> Warm: blur
        Hot --> CoolDown: deactivate
        CoolDown --> Hot: activate (focused)
        CoolDown --> Warm: activate (unfocused)
        CoolDown --> Cold: cool-down elapses
    }
```

> **Perspective: System context of one tab's lifecycle.** Use this to reason about when autofill may act on a given tab. Most labels name an external signal; `settle` and `cool-down elapses` are autofill's own timers firing, with no user or browser action behind them. This diagram omits timer duration, the page transition buffer, and messages transmitted in response to state changes.

"Active" and "focused" are signals controlled by the browser. The states are virtual, owned by autofill and layered on top of them. The delays that make warm-up and cool-down stable and the churn they absorb belong to the protocol's [gating and delays](#gating-and-delays).

### Event transitions

Each label on the diagram is an event. An event asserts one fact about one tab, and autofill derives it from what the browser, the account services, and autofill's own sensors report:

| Event                           | Asserts                                                                                | Derived                                                                                                                                                                                                                        |
| ------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| login                           | At least one account is signed in, locked or unlocked.                                 | The extension's account statuses. The extension is logged out when every account it lists is logged out, or when no accounts are listed. A locked account is signed in. Delivered to every tab.                                |
| logout                          | Every account is signed out, or no accounts are listed                                 | The same reduction, crossing the other way. Delivered to every tab.                                                                                                                                                            |
| activate (focused or unfocused) | This tab became its window's active tab.                                               | The browser activating the tab, creating it as its window's active tab, or attaching it to a window as that window's active tab. It carries whether its window is focused at that moment.                                      |
| deactivate                      | This tab stopped being its window's active tab.                                        | Every activate delivers a deactivate to the tab its window previously held active. Detaching a tab from its window deactivates it too.                                                                                         |
| focus                           | This tab is its window's active tab, and that window became the focused window.        | The browser focusing the tab's window.                                                                                                                                                                                         |
| blur                            | This tab is its window's active tab, and that window stopped being the focused window. | The browser focusing a different window, or confirming that no browser window is focused.                                                                                                                                      |
| command                         | A user-initiated fill targets this tab.                                                | Every user-initiated fill entry point.                                                                                                                                                                                         |
| interact                        | The user became active in this tab's page.                                             | The [activity sensor](../content/monitoring/activity/model.md) reporting the user active in any frame of the tab. A report that the user became idle produces no event. Every report that the user became active is delivered. |
| settle                          | The tab stayed active through the settling interval.                                   | Autofill's own timer.                                                                                                                                                                                                          |
| cool-down elapses               | The tab stayed inactive through the cool-down interval.                                | Autofill's own timer.                                                                                                                                                                                                          |

A tab enters the machine when autofill first hears of it: on its first event, or when a frame of the tab has the autofill scripts injected, whichever comes first. A tab that enters while anyone is signed in reports its entry as a transition from frozen to cold, the _seed_. A tab that enters while everyone is signed out is frozen and reports nothing until login. So a tab opened in the background is known from its page's load, whether or not it is ever activated, and a tab autofill has not heard of has taken no transition.

The browser's raw signals are noisier than the facts the events assert, so delivery follows two rules:

- **Exactly one event per genuine change.** A signal that restates a fact autofill already holds produces no event. A redundant event carries no information, and the machine ignores one rather than letting it cancel a running settle or cool-down.
- **Events reach only the tabs they concern.** A change of focused window is at most two events: blur for the previously focused window's active tab and focus for the newly focused window's active tab. Every other tab, in either window, receives nothing. A tab that is not its window's active tab has no focus to gain or lose.

Login and logout read the extension as a whole, not the active account: the question is whether anyone is signed in. Locking, unlocking, switching between signed-in accounts, and the active account logging out while another stays signed in change no tab's state.

When autofill receives a signal it cannot interpret against what it knows, such as a window it has no record of, it asks the browser for the current windows and their active tabs rather than guessing. A report that no window is focused is confirmed this way before it becomes a blur, because some platforms report it spuriously in the middle of a switch between two windows.

### States are virtual

This state machine models browser interaction patterns. Its states do not represent real experiences. They are a way to reason about events significant to the autofill system. Autofill logic must not couple to discrete states. It should, instead, interpret state transitions.

> [!IMPORTANT]
> A transition is a momentary fact: it states what changed, and it stays true after the moment passes. A state field offers no such guarantee. A settling tab moves on with no signal to mark its arrival, so a stored state describes the past as readily as the present. Reporting both the state being left and the state being entered is what lets a consumer act on a change without keeping a state of its own.

A resolved transition leaves the module as a signal that this frame has reached a point where autofill _may_ act. Whether a fill actually happens is autofill's decision, governed by its own settings and policy (see [`autofill.design.md`](../autofill.design.md)), independent of the lifecycle. This is the reciprocal of one-directional reporting: producers report facts, the lifecycle reconciles them into an opportunity, and autofill decides what to make of it.

## The page lifecycle

The [navigation sensor](../content/monitoring/navigation/model.md) observes this lifecycle. That model defines a page transition, and what the sensor reports. The browser identifies the document that reports a page transition; the background never identifies it by a URL the page reports. Each transition is also attributed to the account that is active when the background receives it.

Reporting is one-directional. The sensor states that a page transition happened; it does not decide whether a fill should follow. That is the background's decision, made at a single evaluation point (see [Buffering transitions](#buffering-transitions)). This keeps the sensor simple and lets new transition producers feed the same point without each re-deriving policy.

The navigation sensor is enabled only while autofill on page load is enabled. A frame whose sensor is never enabled reports no page transitions, so the setting gates page-load reporting without gating injection.

The browser runs the page-load trigger once as each document loads, and it reports whether its document is still loading. Some browsers also run it in documents that loaded before the extension was installed or updated; those are not loading. Scripts injected later cannot tell for themselves whether they arrived with the load. The background determines which arrivals came with the document's load and verifies the load to the navigation sensor of each one. Scripts that arrive again report no load.

### Buffering transitions

Autofill can only fill a frame whose fill targeting is live — fill targeting is what makes the page details available to act on. A page-load fill therefore depends on it, and the two are not ordered against each other: a frame's enabled set may start navigation before, after, or with fill targeting, and the frames of a tab that reached cold by a transition report page transitions with fill targeting inert.

The background bridges that sequencing gap with a buffer that carries each reported transition through a small state machine, keyed on `(tab, frame)` so simultaneous navigations across many frames advance independently. Only the latest transition per frame is kept; a fresh transition replaces the one before it.

Reconciliation interprets the reporting tab's transitions (see [The tab lifecycle](#the-tab-lifecycle)). A reported transition is:

- **buffered** while its tab is cold, warming up, warm, or cooling down. A transition reported on such a tab is effectively "paused", and may resume when the user next selects the tab, or, for a warm tab, returns to its window. A buffered transition can outlive fill targeting.
- **resolved** when its tab reaches hot. Resolved transitions leave the buffer as an opportunity for autofill to act on (see [`autofill.design.md`](../autofill.design.md)). A transition reported while its tab is already hot resolves at once.
- **dropped** when its tab is frozen, when its tab changes into warm, when its tab changes from warm into any state but hot, when its frame is lost, when it outlives its age bound, or when the buffer is cleared (below).

A transition stays actionable for a bounded time from its report, a tuned value. One that outlives the bound is dropped wherever it is held: buffered, or restored after a restart. A resolved transition past its bound is refused by whatever acts on it. A page loaded long ago therefore never fills when its tab is finally viewed.

The buffer follows the active account, and the scripts that report to it:

- **When the active account locks or logs out,** the buffer is cleared and admission ends; transitions reported afterwards are dropped. This keeps one session from leaking into another, and an unlock never resolves a transition reported while the account was locked. Admission resumes once the active account is an unlocked account again, whether by a login, an unlock, or a switch.
- **When the active account changes to another unlocked account,** the buffer is cleared and admission continues. The session the transitions belonged to has ended.
- **When the active account changes to a locked account,** the buffer is cleared and admission ends.
- **When the autofill scripts are reloaded,** the buffer is cleared and admission continues. The scripts that reported are replaced, and the scripts that replace them report afresh.

> [!NOTE]
> **Buffering tracks the path to hot**, independent of fill targeting. Cold has fill targeting inert and warm has it live, and both buffer: a page loaded in a background tab waits for the user to select the tab, and a page loaded while its tab is warm waits for the user to return to the window. A transition waits on a warm tab only for a change into hot, in case the user has switched to another application. A change into warm drops the waiting transitions, as does a change from warm into any other state.

A **command** — a user-initiated fill targeting the tab (see [Event transitions](#event-transitions)) — _consumes_ a buffered transition instead of resolving it. The command carries its own fill, so a page-load opportunity for the same tab would trigger a redundant second fill. The command drives the tab to hot early, which drops the pending transition rather than surfacing it.

### Releasing and expiring a resolved transition

A transition is released while its tab is hot, and the resolved transition carries a cancellation token that is cancelled when that release ends: when the tab leaves hot or is removed, and when a newer transition for the same frame resolves. The token belongs to the transition. Whatever acts on the opportunity reads it, and the transition buffer neither knows nor decides what it cancels. Passing the deadline does not cancel the token, and whatever acts on the transition refuses one that is past its deadline. A tab that leaves hot has not ended its lifecycle. It ends only the release of the transitions that its hot state gave.

### Completing a lifecycle

A frame's lifecycle lasts while the frame exists in an open tab and the active account has a session. It **completes** when any of the following occurs:

- its tab is removed;
- its frame is lost;
- the active account locks or logs out;
- the active account changes.

Completion is a single signal, whatever its cause. [`completion/model.md`](./completion/model.md) describes the model in full. See also [`orchestration/design.md`](../orchestration/design.md#cancellation), where the orchestrator cancels fills when the lifecycle of their target completes.

## The lifecycle protocol

Lifecycle messages flow one-way from the background to content scripts. Each is a messaging contract between the autofill lifecycle module and the content scripts it addresses. Two commands compose the protocol:

- **monitor** — carries a frame's [enabled set](../content/monitoring/model.md#concepts): every sensor that should be live in the frame. Each script's monitor starts the registered sensors in the set and stops the rest.
- **load verified** — the [load verification](../content/monitoring/navigation/model.md#concepts) for a frame whose scripts arrived with the document's load. It is sent once, on injection, and carries nothing else. It is not tab state: only the injection knows it.

`monitor` is complete rather than incremental, and idempotent at its receivers, so the broadcast layer can fan out without worrying about exact receiver state. Sensors report back by their own messages; the protocol carries nothing from content scripts to the background.

### Routing

Knowing which frames exist (above) is what makes routing possible: each injected bootstrap is a content script the module can address, from injection until extension context loss. A `monitor` command fans out to every known `(tab, frame)` pair in the tab it concerns. A pair is known from its injection or its first connection, whichever comes first, so a frame injected while its tab warms up receives its tab's enabled set as soon as it is known, and a frame whose connection is late still receives the set its tab has now.

The known frames are in-memory background state, so they do not survive a Manifest V3 restart. On restart the background re-injects into every open tab, re-establishing both the connections it tracks and each frame's enabled set. Those documents have already loaded, so the re-injected scripts receive no load verification and report no load; only later same-document navigations, and loads of new documents, produce page transitions. A transition reported after a restart cannot be honored until fill targeting is live again in its frame, because a fill depends on fill targeting.

A restart loses more than the known frames. The gate timers and the enabled sets they decide are in-memory too, so a service worker terminated while a tab is cooling down comes back with no memory of which tabs had fill targeting live or were counting down. Reconstruction rests on the default in [Triggers](#triggers): a tab that has taken no transition has no sensors enabled. A reconnecting frame on such a tab is sent an empty enabled set, which stops anything its document left live, and fill targeting is rebuilt only on tabs whose transitions show the user viewing them. A cool-down lost to termination cannot leave fill targeting stranded on a tab the user has left, nor can a reconnecting frame on such a tab resurrect fill targeting the lost cool-down would have stopped.

### Gating and delays

Driving fill targeting straight off the browser's raw active/inactive signal would churn: stopping it discards the field maps and observer graph it built, and starting it again rebuilds them from scratch. A user cycling through tabs with ctrl+tab, or flipping to a tab and straight back, would pay that teardown-and-rebuild cost on every flick. Two gates absorb the churn by delaying the state transitions the tab lifecycle triggers, and they are deliberately asymmetric.

- The **settle** delays _entry_: a newly-active tab starts fill targeting only after it has stayed active for a short settling interval (warm-up). A tab merely passed through never settles, so ctrl+tab cycling triggers nothing. Window focus at the moment of the settle picks the destination — the focused window's active tab settles to hot, a background window's active tab to warm. The user interacting with the page ends the settle early when the tab's window is focused: the tab settles to hot at once. A tab merely passed through receives no input, so this reintroduces no churn, and a user already working in the page has fill targeting live by the time they reach a field. In a window that is not focused, an interaction changes nothing: the tab waits for the settle, and the window gaining focus first only changes where the settle sends it.
- The **cool-down** delays _exit_: a tab the user leaves keeps fill targeting live for a cool-down interval before it stops. A flip-back inside that interval finds fill targeting still in flight and rebuilds nothing.

The two are asymmetric — a tab inherits the settle delay on the way up and adds the cool-down delay on the way down — so fill targeting starts decisively yet lingers cheaply. The settling and cool-down intervals are tuned values, chosen to sit below the time of a deliberate return to a tab; their values are an operational tuning concern, not part of the design.

### Triggers

A frame's enabled set follows its tab's transitions. Each state a tab enters names the sensors that are live in its frames; a transition that changes the set sends `monitor` with the new one. Login and a Manifest V3 restart are not distinct triggers — they are the machine driving each tab to its state, which fires the same edges.

| Tab state               | Enabled set                  |
| ----------------------- | ---------------------------- |
| No transition taken     | none                         |
| Frozen                  | none                         |
| Cold                    | navigation\*                 |
| Warm-up                 | activity, navigation\*       |
| Warm, hot, or cool-down | fill targeting, navigation\* |

\* `navigation` is enabled only while autofill on page load is enabled. A change of the setting sends `monitor` to every known frame whose set changes.

| Trigger                                            | Target                           | Command sent                                                                                              |
| -------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------- |
| A frame's scripts are injected                     | One `(tab, frame)`               | `monitor` with its tab's enabled set, and `load verified` if the scripts arrived with the document's load |
| A tab's state changes, and its enabled set with it | Every known `(tab, frame)` on it | `monitor` with the new enabled set                                                                        |
| Autofill on page load is enabled or disabled       | Every known `(tab, frame)`       | `monitor` with each tab's new enabled set                                                                 |

The extension logging out is the frozen edge above: every tab's enabled set becomes empty. Among the protocol's triggers, the unlocked boundary does not participate: crossing it (a lock or an unlock) sends no command, because the enabled set rides tab state and the setting, and a lock changes neither. A lock still clears the buffer, ends its admission, and completes every lifecycle (see [Buffering transitions](#buffering-transitions) and [Completing a lifecycle](#completing-a-lifecycle)).

## Disposal

The graph-wide disposal path fires exactly once, on extension context loss. It disposes the frame's monitor first, which stops every live sensor and disposes the disposable sensor implementations, so disposal begins from a known state (a sensor whose stop fails is handled as the model's failure semantics describe). Then it tears down the autofill content script's services: it removes the always-on UI plane's listeners, clears terminal state, and destroys the services that own UI and iframes, for the graph-wide cleanup of resources that have no place in monitoring's reversible scope.
