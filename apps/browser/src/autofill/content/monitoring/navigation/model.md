> **Scope:** This document describes the model of the navigation sensor: its concepts, invariants, terminology, and semantics.
>
> **Audience:** Engineers should align their decisions and code generators should align their implementation with the model described within this document. It is prescriptive and broad. It is not a specification.

# The navigation sensor

The navigation sensor is a [sensor](../model.md) that reports the page transitions of its frame's
document: the document's load, and each same-document navigation found while the sensor is live. A
report says only that a page transition happened.

## Concepts

- **Page transition** — a moment at which a document may have become ready to act on. A page
  transition is either a load transition or a same-document navigation.
- **Load transition** — the page transition of a document becoming available to the frame's content
  scripts.
- **Same-document navigation** — the page transition of a document whose location changes while the
  document stays the same, as in the
  [Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API). A change of
  location that changes no content is still a same-document navigation. A navigation to a new
  document is that document's load transition, not a page transition of the old one.
- **Location** — the document's URL, including its fragment.
- **Load verification** — the background's statement, by message, that a captured load transition
  is real: the sensor's scripts arrived with the document's load. Scripts that arrive again in a
  document that has already loaded receive none.

## Invariants

1. **A report names no document.** The page supplies nothing that identifies the document, so a
   report cannot claim a page transition for another document.
2. **A report carries no detail.** It carries neither the location nor what changed.
3. **The sensor captures the load transition when it is registered.** The load is recorded as close
   to the scripts' arrival as the sensor can, not when the sensor first starts.
4. **A captured load transition is reported only once it is verified.** The sensor cannot tell on
   its own whether its scripts arrived with the document's load or arrived again later, and the
   page holds no record of a load for the sensor to read. A capture that is never verified is never
   reported.
5. **A captured load transition is reported at most once.** Reporting it discards it.
6. **While live, each difference the sensor finds from its reference location is one same-document
   navigation.** The reference location is the location when the sensor started, or at its last
   same-document navigation, whichever is later. Changes that cancel out before the sensor looks
   are not found.
7. **An inert sensor reports nothing.** A change of location while the sensor is inert is not
   reported, and is not found later, because a start takes the current location afresh.
8. **Reporting is one-directional.** The sensor states that a page transition happened. It does not
   consult settings, the account, or the state of other sensors.

## Semantics

### The sensor is registered

The sensor captures the load transition, unverified.

### A load verification arrives

| Load transition | Sensor | Outcome                                                          |
| --------------- | ------ | ---------------------------------------------------------------- |
| captured        | inert  | The load transition is verified, and is reported when it starts. |
| captured        | live   | The sensor reports the load transition, and discards it.         |
| not captured    | —      | Nothing changes.                                                 |

### The sensor starts

| Load transition         | Outcome                                                |
| ----------------------- | ------------------------------------------------------ |
| captured and verified   | The sensor reports it, and discards it.                |
| captured and unverified | The sensor holds it, and reports it if it is verified. |
| not captured            | The sensor reports nothing.                            |

The sensor takes the current location as its reference location.

### The location differs from the reference location while the sensor is live

The sensor reports a same-document navigation, and takes the current location as its reference
location.

### The sensor stops

The sensor stops looking at the location, discards its sensor-scoped state, and reports nothing.

## What the model does not decide

- **When the sensor is live.** The [monitor](../model.md) decides that, from the enabled set.
- **Whether the navigation sensor is enabled.** The autofill lifecycle service decides that, in
  keeping with [we are guests on the page](../../../principles.md#we-are-guests-on-the-page).
- **When the scripts arrive in a document.** The autofill service decides that when it injects them.
