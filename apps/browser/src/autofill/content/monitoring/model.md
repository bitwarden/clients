> **Scope:** This document describes the model of content monitoring: its concepts, invariants, terminology, and semantics.
>
> **Audience:** Engineers should align their decisions and code generators should align their implementation with the model described within this document. It is prescriptive and broad. It is not a specification.

# Content monitoring

A content script observes its frame through sensors. In each script, a monitor starts and stops the
sensors registered with it so that the sensors live in the script match the enabled set the
autofill lifecycle service last sent to the frame. The model does not decide which sensors are
enabled, and it does not decide what any sensor observes.

## Concepts

- **Sensor** — a named kind of observation of a frame, started and stopped apart from every other
  kind. The sensors are fill targeting, navigation, and activity.
- **Implementation** — a part of a content script that holds a sensor's logic and observes the frame
  on the sensor's behalf. It keeps the invariants below; it is not itself the sensor. A sensor may
  have several implementations in one script, and none in another.
- **Monitor** — the controller of a content script's sensors. Implementations register with it, and
  it starts and stops their sensors, and disposes the disposable implementations. Each script has
  one monitor.
- **Enabled set** — the complete set of sensors that should be live in a frame. It names every such
  sensor, not a change from the set before it.
- **Live set** — the sensors live in a script.
- **Inert set** — the registered sensors inert in a script.
- **Sensor-scoped state** — what an implementation keeps in service of its observation, from the
  moment it is registered until its sensor stops.
- **Disposable** — able to be ended for good, in the sense of
  [explicit resource management](https://tc39.es/proposal-async-explicit-resource-management/). A
  monitor is disposable. An implementation is disposable when it has disposal of its own.

## Terminology

| Term               | Meaning                                                                              |
| ------------------ | ------------------------------------------------------------------------------------ |
| **Register**       | To make an implementation controllable by a monitor, under the sensor it implements. |
| **Registered**     | An implementation has been registered, and the monitor has told it so.               |
| **Capture**        | To record an observation of the frame without reporting it.                          |
| **Start**          | To begin a sensor's observation of the frame. The sensor becomes live in the script. |
| **Stop**           | To end a sensor's observation of the frame. The sensor becomes inert in the script.  |
| **Live**           | A sensor has started in a script and not stopped since.                              |
| **Inert**          | A registered sensor is not live in a script.                                         |
| **Monitor** (verb) | To bring a script's registered sensors into line with an enabled set.                |
| **Report**         | To state a sensor's observation to the background, by message.                       |
| **Disqualify**     | To end a monitor's control of an implementation that failed.                         |

## Invariants

1. **Construction is inert.** A newly constructed implementation observes nothing and changes
   nothing in the frame until it is registered, so implementations can be constructed at any time.
2. **Start and stop are idempotent.** Starting a live sensor or stopping an inert one changes
   nothing, so monitoring the same enabled set twice is the same as monitoring it once.
3. **Stop discards sensor-scoped state.** A sensor started again does not reason from what it kept
   before it stopped.
4. **The enabled set is complete.** A registered sensor absent from the enabled set stops, so an
   empty enabled set leaves nothing live.
5. **A monitor ignores enabled sensors it has no registration for.** One enabled set serves every
   script in a frame, whatever each script implements.
6. **Within one monitoring, sensors start in the order they were registered and stop in reverse
   order.** An implementation started in a monitoring may rely on the implementations registered
   before it that the same monitoring starts having started first, unless one of them failed and was
   disqualified.
7. **Disposal begins from an empty live set.** Disposing a monitor stops its live sensors, then
   disposes each disposable implementation, so no disposal runs against a live sensor. The exception
   is a sensor whose stop failed: it is not stopped again before its implementation is disposed.
8. **Sensor data is absent until a sensor reports it.** Sensors communicate by message, so a
   sensor's data is absent to its consumers until a report arrives.
9. **Being told it is registered is idempotent.** Telling a registered implementation again changes
   nothing.
10. **A registered implementation may capture, and reports only while its sensor is live.** What it
    captures while inert reaches the background only after its sensor starts.
11. **Within one monitoring, stops come before starts.** A sensor leaving the live set stops before
    a sensor entering it starts. Stops caused by disqualifying a failed implementation happen when
    it fails.
12. **The monitor outlives one implementation's failure.** An implementation that fails during
    registration, starting, or stopping is disqualified, and the monitor goes on controlling the others.
13. **Each disposable implementation is disposed at most once.** It is disposed when it is
    disqualified, or when its monitor is disposed, whichever comes first.

## Semantics

### An implementation registers

The monitor records the implementation under its sensor, then tells the implementation it is
registered.

| Sensor in the last enabled set | Monitor disposed | Already disqualified | Outcome                         |
| ------------------------------ | ---------------- | -------------------- | ------------------------------- |
| yes                            | no               | no                   | The implementation starts.      |
| no                             | no               | no                   | The implementation stays inert. |
| —                              | yes              | —                    | The registration is ignored.    |
| —                              | —                | yes                  | The registration is ignored.    |

### A monitor receives an enabled set

The monitor compares each registered sensor against the enabled set and the live set, and acts on
the difference. It stops sensors before it starts any, and finishes acting before it reads another
enabled set.

| Registered | In the enabled set | Live | Outcome                                         |
| ---------- | ------------------ | ---- | ----------------------------------------------- |
| yes        | yes                | no   | The sensor starts.                              |
| yes        | yes                | yes  | Nothing changes.                                |
| yes        | no                 | yes  | The sensor stops.                               |
| yes        | no                 | no   | Nothing changes.                                |
| no         | yes                | —    | Ignored. The sensor has no implementation here. |

After it acts, the live set is the registered sensors in the enabled set. An empty enabled set stops
every live sensor without disposing the monitor, and a later enabled set starts sensors again.

### An implementation fails

An implementation fails when it throws while being told it is registered, while saying whether its
sensor is live, or while being started or stopped. The monitor logs the failure, disqualifies the
implementation, and carries on with the rest of the registration or monitoring it was carrying out.

| Failed while          | Outcome                                                                                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| told it is registered | The implementation's live sensors stop, in reverse order of registration. It is disposed if it is disposable. It does not start.                                       |
| started               | The implementation's live sensors stop, in reverse order of registration, including a sensor that went live before failing. It is disposed if it is disposable.        |
| stopped               | The implementation's other live sensors stop, in reverse order of registration. The sensor whose stop failed is not stopped again. It is disposed if it is disposable. |

Stopping a failed implementation is a best effort. An implementation that is not disposable keeps
whatever its failure left behind. A disqualified implementation is never controlled again, even if
it registers again.

### A monitor is disposed

The monitor stops reading enabled sets, stops every live sensor in reverse order of registration,
then disposes each disposable implementation once, in reverse order of its last registration. A
failure while stopping or disposing one implementation is logged, and the monitor goes on with the
rest.

| Implementation | Outcome                                          |
| -------------- | ------------------------------------------------ |
| disposable     | Its live sensors stop, then it is disposed.      |
| not disposable | Its live sensors stop. Whatever owns it ends it. |
| disqualified   | Nothing more happens to it.                      |

## What the model does not decide

- **Which sensors are enabled in a frame, and how and when the enabled set is sent.** The autofill
  lifecycle service decides that.
- **What fill targeting observes.** The fill-targeting services decide that: the collect autofill
  content service, the autofill overlay content service, and the autofill inline menu content
  service.
- **What activity is.** The [activity sensor](./activity/model.md) decides that.
- **What a page transition is.** The [navigation sensor](./navigation/model.md) decides that.
- **When a script is constructed and when it is disposed.** The content script bootstrap decides
  that, on injection and on loss of the extension context.
