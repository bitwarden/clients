> **Scope:** This document describes the model of the activity sensor: its concepts, invariants, terminology, and semantics.
>
> **Audience:** Engineers should align their decisions and code generators should align their implementation with the model described within this document. It is prescriptive and broad. It is not a specification.

# The activity sensor

The activity sensor is a [sensor](../model.md) that observes user input in its frame. While it is
live, it reports when the user becomes active and when the user becomes idle. A report says only
which; it carries nothing about the input.

## Concepts

- **User input** — input that counts toward activity: a trusted pointer press, from any kind of
  pointer, or a trusted key press. A key press is not user input when the key pressed is a modifier
  key, or when it is Tab pressed with a modifier key other than Shift held. Scrolling, pointer
  movement, and focus are not user input.
- **Activity** — user input arriving in the frame over time. The sensor's states describe it.
- **Threshold** — the length of time after the last user input at which the user becomes idle. It
  is short and fixed.

The names active, idle, and threshold are borrowed from the
[Idle Detection API](https://developer.mozilla.org/en-US/docs/Web/API/Idle_Detection_API). The
sensor's meanings differ: it observes one frame rather than the device, it counts only user input,
its threshold is seconds rather than minutes, and it starts idle. The sensor does not use that API,
which is not on the standards track.

## Terminology

| Term             | Meaning                                                                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Active**       | The sensor has seen user input, and the threshold has not passed since the last of it. Not the same as [`UserActivation.isActive`](https://developer.mozilla.org/en-US/docs/Web/API/UserActivation/isActive). |
| **Idle**         | The sensor is not active.                                                                                                                                                                                     |
| **Modifier key** | Ctrl, Alt, Meta, or Shift.                                                                                                                                                                                    |
| **Trusted**      | Dispatched by the browser, not by a script on the page, in the sense of the DOM's [`isTrusted`](https://dom.spec.whatwg.org/#dom-event-istrusted).                                                            |

## Invariants

1. **Only trusted input is user input.** A page cannot forge activity by dispatching events.
2. **Shadow boundaries do not hide user input.** Input inside an open or closed shadow root is user
   input in the frame.
3. **Within one live period, reports alternate.** After a start, the reports run active, idle,
   active, and so on. The sensor never reports the state it is already in.
4. **The user becomes idle when the threshold passes after the last user input.** User input while
   active keeps the user active. The threshold is a lower bound: the browser may delay the idle
   report further.
5. **A report carries no detail of the input.** It says active or idle and nothing more.
6. **The sensor observes its frame and reports for its tab.** Each report concerns the tab the frame
   belongs to.
7. **An inert sensor reports nothing.** Stopping the sensor while the user is active reports
   nothing. Whether the user was active is sensor-scoped state, and the sensor discards it on stop.

## Semantics

### The sensor starts

The sensor is idle. It has seen no user input, and reports nothing until user input arrives.

### User input arrives

| Before | Outcome                                             |
| ------ | --------------------------------------------------- |
| idle   | The user becomes active. The sensor reports active. |
| active | The user stays active. The sensor reports nothing.  |

### The threshold passes after the last user input

The user becomes idle. The sensor reports idle.

### The sensor stops

The sensor reports nothing, and discards whether the user was active. A later start begins idle.

## What the model does not decide

- **When the sensor is live.** The [monitor](../model.md) decides that, from the enabled set.
- **The threshold's value.** It is an operational tuning value, chosen with the content scripts.
