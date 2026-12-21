import { toSafeCsv } from "./safe-csv";

describe("toSafeCsv", () => {
  it.each([
    ["a plain value", "Plain", '"Plain"'],
    ["a comma", "Comma, value", '"Comma, value"'],
    ["a semicolon", "Semi; value", '"Semi; value"'],
    ["an embedded quote", 'Quote "x"', '"Quote ""x"""'],
    ["a leading equals", "=1+1", '"\'=1+1"'],
    ["a leading plus", "+1", '"\'+1"'],
    ["a leading minus", "-1", '"\'-1"'],
    ["a leading at sign", "@SUM(A1)", '"\'@SUM(A1)"'],
    ["a leading tab", "\t=1+1", '"\'\t=1+1"'],
    ["a leading carriage return", "\r=1+1", '"\'\r=1+1"'],
    ["a leading apostrophe", "'quoted", '"\'quoted"'],
    ["a formula with a line break", "=1+1\nx", '"\'=1+1\nx"'],
    ["a formula character later in the value", "a=1+1", '"a=1+1"'],
    ["an empty string", "", '""'],
  ])("writes a cell with %s", (_case, value, expected) => {
    const csv = toSafeCsv([{ value }], { header: false });

    expect(csv).toBe(expected);
  });

  it("writes a quoted header row", () => {
    const csv = toSafeCsv([{ name: "Plain" }]);

    expect(csv).toBe('"name"\r\n"Plain"');
  });

  it("writes a number without escaping it", () => {
    const csv = toSafeCsv([{ value: -1 }], { header: false });

    expect(csv).toBe('"-1"');
  });

  it("escapes a list whose first item opens a formula", () => {
    const csv = toSafeCsv([{ uris: ["=1+1", "https://example.com"] }], { header: false });

    expect(csv).toBe('"\'=1+1,https://example.com"');
  });

  it("writes a date the same way papaparse does", () => {
    const csv = toSafeCsv([{ date: new Date("2026-12-01T10:00:00.000Z") }], { header: false });

    expect(csv).toBe("2026-12-01T10:00:00.000Z");
  });

  it("keeps the column order passed in the config", () => {
    const csv = toSafeCsv([{ b: "2", a: "1" }], { columns: ["a", "b"] });

    expect(csv).toBe('"a","b"\r\n"1","2"');
  });
});
