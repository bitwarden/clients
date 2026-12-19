import { Sensor } from "../../content/monitoring/enums";
import { TabEdgeCause, TabState } from "../enums";
import type { TabEdge } from "../types";

import { sameSensors, sensorsAfter, sentSensors } from "./utils";

const edge = (from: TabState, to: TabState): TabEdge => ({
  from,
  to,
  cause: TabEdgeCause.Settle,
  focused: true,
});

describe("sensorsAfter", () => {
  it("depends on the state entered, not the state left", () => {
    expect(sensorsAfter(edge(TabState.Warm, TabState.Hot))).toEqual(
      sensorsAfter(edge(TabState.CoolDown, TabState.Hot)),
    );
  });
});

describe("sentSensors", () => {
  it.each<[boolean, Sensor[]]>([
    [true, [Sensor.FillTargeting, Sensor.Navigation]],
    [false, [Sensor.FillTargeting]],
  ])("with navigation enabled: %s, sends %j", (navigationEnabled, expected) => {
    const eligible = new Set([Sensor.FillTargeting, Sensor.Navigation]);

    expect(sentSensors(eligible, navigationEnabled)).toEqual(new Set(expected));
  });
});

describe("sameSensors", () => {
  it.each<[Sensor[], Sensor[], boolean]>([
    [[], [], true],
    [[Sensor.Activity, Sensor.Navigation], [Sensor.Navigation, Sensor.Activity], true],
    [[Sensor.Activity], [Sensor.Navigation], false],
    [[Sensor.Activity], [Sensor.Activity, Sensor.Navigation], false],
  ])("compares %j with %j as %s", (a, b, expected) => {
    expect(sameSensors(new Set(a), new Set(b))).toBe(expected);
  });
});
