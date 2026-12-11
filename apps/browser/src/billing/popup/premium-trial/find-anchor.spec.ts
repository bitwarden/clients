import { findAnchor } from "./find-anchor";

describe("findAnchor", () => {
  const selector = '[data-testid="anchor"]';
  let anchor: HTMLElement;

  beforeEach(() => {
    jest.useFakeTimers();
    anchor = document.createElement("button");
    anchor.setAttribute("data-testid", "anchor");
  });

  afterEach(() => {
    anchor.remove();
    jest.useRealTimers();
  });

  it("returns an element that is already rendered", async () => {
    document.body.appendChild(anchor);

    await expect(findAnchor(document, selector)).resolves.toBe(anchor);
  });

  it("waits for an element that renders late", async () => {
    const found = findAnchor(document, selector);
    await jest.advanceTimersByTimeAsync(500);
    document.body.appendChild(anchor);
    await jest.advanceTimersByTimeAsync(100);

    await expect(found).resolves.toBe(anchor);
  });

  it("gives up on an element that never renders", async () => {
    const found = findAnchor(document, selector);
    await jest.advanceTimersByTimeAsync(2100);

    await expect(found).resolves.toBeNull();
  });

  it("stops waiting once it is canceled, even if the element renders afterwards", async () => {
    let canceled = false;
    const found = findAnchor(document, selector, () => canceled);
    await jest.advanceTimersByTimeAsync(300);

    canceled = true;
    document.body.appendChild(anchor);
    await jest.advanceTimersByTimeAsync(100);

    await expect(found).resolves.toBeNull();
  });
});
