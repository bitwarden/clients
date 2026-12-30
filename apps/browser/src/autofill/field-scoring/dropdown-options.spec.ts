import type AutofillField from "../models/autofill-field";

import { listsOtherThanCountries, rolesOfOptions } from "./dropdown-options";
import { fieldWith, optionsOf } from "./field-scoring.spec-util";

const dropdown = (options: string[], values?: string[]): AutofillField =>
  fieldWith({ type: "select-one", tagName: "select", selectInfo: optionsOf(options, values) });

const oneTo = (last: number) => Array.from({ length: last }, (_, index) => String(index + 1));
const padded = oneTo(12).map((month) => month.padStart(2, "0"));
const monthNames = [
  ...["January", "February", "March", "April", "May", "June"],
  ...["July", "August", "September", "October", "November", "December"],
];
const years = oneTo(12).map((year) => String(2025 + Number(year)));

describe("rolesOfOptions", () => {
  const monthRoles = ["birthdateMonth", "cardExpirationMonth"];
  const yearRoles = ["birthdateYear", "cardExpirationYear"];

  it.each<[string, AutofillField]>([
    ["numbers", dropdown(oneTo(12))],
    ["numbers with a zero", dropdown(["MM", ...padded])],
    ["names", dropdown(["Month", ...monthNames])],
    ["short names", dropdown(monthNames.map((name) => name.slice(0, 3)))],
    ["numbers and names", dropdown(monthNames.map((name, index) => `${padded[index]} - ${name}`))],
    [
      "names in any language with numbers as values",
      dropdown(["Januar", ...monthNames.slice(1)], oneTo(12)),
    ],
  ])("sees months in %s", (_, field) => {
    expect([...rolesOfOptions(field)].sort()).toEqual(monthRoles);
  });

  it("sees years", () => {
    expect([...rolesOfOptions(dropdown(["Year", ...years]))].sort()).toEqual(yearRoles);
  });

  it.each<[string, AutofillField]>([
    ["days", dropdown(["Day", ...oneTo(31)])],
    ["some months", dropdown(oneTo(6))],
    ["hours", dropdown(oneTo(24))],
    ["a few years", dropdown(["2025", "2026"])],
    ["anything else", dropdown(["Small", "Medium", "Large", "Extra large", "Huge"])],
    ["no options", dropdown([])],
    ["a text field", fieldWith()],
  ])("sees nothing in %s", (_, field) => {
    expect(rolesOfOptions(field).size).toBe(0);
  });

  it.each([{ options: null }, { options: [null, [], [null, null], "text"] }, "text"])(
    "copes with %j",
    (selectInfo) => {
      expect(rolesOfOptions(fieldWith({ selectInfo })).size).toBe(0);
      expect(listsOtherThanCountries(fieldWith({ selectInfo }))).toBe(false);
    },
  );
});

describe("listsOtherThanCountries", () => {
  it.each<[string, AutofillField]>([
    ["English names", dropdown(["Select", "Afghanistan", "Åland Islands", "Albania", "Algeria"])],
    ["German names", dropdown(["Deutschland", "Österreich", "Schweiz", "Frankreich", "Italien"])],
    ["Japanese names", dropdown(["日本", "アメリカ合衆国", "フランス", "ドイツ", "イタリア"])],
    ["a list too short to tell", dropdown(["Select a country"])],
    ["no list", fieldWith()],
  ])("is false for %s", (_, field) => {
    expect(listsOtherThanCountries(field)).toBe(false);
  });

  it.each<[string, AutofillField]>([
    [
      "languages, whose codes are those of countries",
      dropdown(
        ["English", "Deutsch", "Svenska", "Suomi", "Italiano"],
        ["en", "de", "sv", "fi", "it"],
      ),
    ],
    [
      "markets, which add a currency",
      dropdown(
        ["Australia · AUD", "Austria · €EUR", "Belgium · €EUR", "Canada · CAD", "Japan · ¥JPY"],
        ["au", "at", "be", "ca", "jp"],
      ),
    ],
    ["calling codes", dropdown(["+1", "+31", "+44", "+49", "+81"], ["US", "NL", "GB", "DE", "JP"])],
  ])("is true for %s", (_, field) => {
    expect(listsOtherThanCountries(field)).toBe(true);
  });
});
