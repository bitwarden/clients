const sections = (markdown: string) =>
  markdown
    .split(/^(?=## )/m)
    .map((section) => section.trim())
    .filter(Boolean);

const findSection = (markdown: string, heading: string) => {
  const all = sections(markdown);
  const index = all.findIndex((section) => section.split("\n", 1)[0] === `## ${heading}`);
  if (index === -1) {
    throw new Error(`Guidance has no "## ${heading}" section`);
  }
  return { all, index };
};

/** Returns one `## <heading>` section of a component's guidance file, for rendering in its MDX page. */
export function guidanceSection(markdown: string, heading: string): string {
  const { all, index } = findSection(markdown, heading);
  return all[index];
}

/** Returns a component's guidance file without one `## <heading>` section. */
export function guidanceWithoutSection(markdown: string, heading: string): string {
  const { all, index } = findSection(markdown, heading);
  return all.filter((_, i) => i !== index).join("\n\n");
}
