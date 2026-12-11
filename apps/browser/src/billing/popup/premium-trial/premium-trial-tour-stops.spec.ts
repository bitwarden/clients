import { BodyInsert, INSERT_MARKS, splitBody, TOUR_STOPS } from "./premium-trial-tour-stops";

describe("splitBody", () => {
  const [first, second, third] = INSERT_MARKS;
  const icon: BodyInsert = "moreOptionsIcon";

  it("keeps a body with no inserts whole", () => {
    expect(splitBody("Send files securely.", [])).toEqual([
      { kind: "text", text: "Send files securely." },
    ]);
  });

  it("sets a menu option's name in bold where its mark is", () => {
    expect(splitBody(`Select ${first}.`, [{ bold: "shareViaLink" }])).toEqual([
      { kind: "text", text: "Select " },
      { kind: "bold", key: "shareViaLink" },
      { kind: "text", text: "." },
    ]);
  });

  it("places an icon and two names in the order of their marks", () => {
    const inserts: BodyInsert[] = [icon, { bold: "edit" }, { bold: "attachments" }];

    expect(
      splitBody(`Click ${first} by any item, select ${second}, then ${third}.`, inserts),
    ).toEqual([
      { kind: "text", text: "Click " },
      { kind: "moreOptionsIcon" },
      { kind: "text", text: " by any item, select " },
      { kind: "bold", key: "edit" },
      { kind: "text", text: ", then " },
      { kind: "bold", key: "attachments" },
      { kind: "text", text: "." },
    ]);
  });

  it("follows the marks when a translation puts them in another order", () => {
    expect(splitBody(`${second} after ${first}`, [icon, { bold: "edit" }])).toEqual([
      { kind: "bold", key: "edit" },
      { kind: "text", text: " after " },
      { kind: "moreOptionsIcon" },
    ]);
  });

  it("leaves no empty part when a mark starts or ends the body", () => {
    expect(splitBody(`${first}${second}`, [icon, { bold: "edit" }])).toEqual([
      { kind: "moreOptionsIcon" },
      { kind: "bold", key: "edit" },
    ]);
  });
});

describe("TOUR_STOPS", () => {
  it.each(Object.entries(TOUR_STOPS))(
    "gives %s no more inserts than there are marks",
    (_, stop) => {
      expect((stop.bodyInserts ?? []).length).toBeLessThanOrEqual(INSERT_MARKS.length);
    },
  );
});
