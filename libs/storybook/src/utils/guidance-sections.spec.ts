import { guidanceSection, guidanceWithoutSection } from "./guidance-sections";

const guidance = `## Usage

Use it for actions.

### Types

- primary

## Content

Use sentence case.

## Accessibility

Name it.
`;

describe("guidanceSection", () => {
  it("returns the section with its subsections", () => {
    expect(guidanceSection(guidance, "Usage")).toBe(
      "## Usage\n\nUse it for actions.\n\n### Types\n\n- primary",
    );
  });

  it("throws when the section is missing", () => {
    expect(() => guidanceSection(guidance, "Why")).toThrow('Guidance has no "## Why" section');
  });

  it("does not match a heading that only starts with the name", () => {
    expect(() => guidanceSection("## Usage notes\n\nText", "Usage")).toThrow();
  });
});

describe("guidanceWithoutSection", () => {
  it("returns the other sections in order", () => {
    expect(guidanceWithoutSection(guidance, "Usage")).toBe(
      "## Content\n\nUse sentence case.\n\n## Accessibility\n\nName it.",
    );
  });

  it("returns an empty string when that was the only section", () => {
    expect(guidanceWithoutSection("## Usage\n\nText", "Usage")).toBe("");
  });
});
