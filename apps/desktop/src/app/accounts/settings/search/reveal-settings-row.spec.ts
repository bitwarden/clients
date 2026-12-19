import {
  SETTINGS_ROW_HIGHLIGHT_FADE_MS,
  SETTINGS_ROW_HIGHLIGHT_MS,
  clearSettingsRowHighlight,
  revealSettingsRow,
} from "./reveal-settings-row";

describe("revealSettingsRow", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    clearSettingsRowHighlight();
    jest.useRealTimers();
    document.body.innerHTML = "";
  });

  function renderRows() {
    document.body.innerHTML = `
      <div id="settings-row-theme">
        <span>Theme</span>
        <button type="button" disabled id="disabled">x</button>
        <input type="checkbox" id="switch" />
        <button type="button" id="later">y</button>
      </div>
      <div id="settings-row-sync"><span>Sync</span></div>`;
    return {
      theme: document.getElementById("settings-row-theme")!,
      sync: document.getElementById("settings-row-sync")!,
    };
  }

  it("scrolls the row into view and focuses its first enabled control", () => {
    const { theme } = renderRows();
    theme.scrollIntoView = jest.fn();

    revealSettingsRow(theme);

    expect(theme.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(document.activeElement?.id).toBe("switch");
    expect(theme.hasAttribute("tabindex")).toBe(false);
  });

  it("suppresses the focus ring by default and keeps it for keyboard reveals", () => {
    const { theme } = renderRows();
    const control = document.getElementById("switch")!;
    const focus = jest.spyOn(control, "focus");

    revealSettingsRow(theme);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false });

    revealSettingsRow(theme, true);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: true });
  });

  it("focuses a row without a control without showing an outline", () => {
    const { sync } = renderRows();
    const focus = jest.spyOn(sync, "focus");

    revealSettingsRow(sync, true);

    expect(sync.getAttribute("tabindex")).toBe("-1");
    expect(sync.classList).toContain("tw-outline-none");
    expect(document.activeElement).toBe(sync);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true, focusVisible: false });
  });

  it("removes the temporary tabindex and outline class once the row loses focus", () => {
    const { sync } = renderRows();
    revealSettingsRow(sync);

    sync.blur();

    expect(sync.hasAttribute("tabindex")).toBe(false);
    expect(sync.classList).not.toContain("tw-outline-none");
  });

  it("keeps a tabindex that the row already had", () => {
    const { sync } = renderRows();
    sync.setAttribute("tabindex", "0");
    revealSettingsRow(sync);

    sync.blur();

    expect(sync.getAttribute("tabindex")).toBe("0");
  });

  it("highlights the row, fades it out and then removes every class it added", () => {
    const { theme } = renderRows();

    revealSettingsRow(theme);
    expect(theme.classList).toContain("tw-bg-bg-brand-softer");
    expect(theme.classList).toContain("tw-transition-colors");
    expect(theme.classList).toContain("motion-reduce:tw-transition-none");

    jest.advanceTimersByTime(SETTINGS_ROW_HIGHLIGHT_MS - 1);
    expect(theme.classList).toContain("tw-bg-bg-brand-softer");

    jest.advanceTimersByTime(1);
    // Background removed, transition kept so the fade can run.
    expect(theme.classList).not.toContain("tw-bg-bg-brand-softer");
    expect(theme.classList).toContain("tw-transition-colors");

    jest.advanceTimersByTime(SETTINGS_ROW_HIGHLIGHT_FADE_MS);
    expect(theme.className).toBe("");
    expect(jest.getTimerCount()).toBe(0);
  });

  it("moves the highlight to a newly revealed row and restarts its timer", () => {
    const { theme, sync } = renderRows();

    revealSettingsRow(theme);
    jest.advanceTimersByTime(SETTINGS_ROW_HIGHLIGHT_MS - 100);
    revealSettingsRow(sync);
    jest.advanceTimersByTime(200);

    expect(theme.className).toBe("");
    expect(sync.classList).toContain("tw-bg-bg-brand-softer");
    expect(jest.getTimerCount()).toBe(1);

    jest.advanceTimersByTime(SETTINGS_ROW_HIGHLIGHT_MS + SETTINGS_ROW_HIGHLIGHT_FADE_MS);
    expect(sync.classList).not.toContain("tw-bg-bg-brand-softer");
    expect(jest.getTimerCount()).toBe(0);
  });

  it("clearSettingsRowHighlight cancels pending timers and removes the highlight", () => {
    const { theme } = renderRows();

    revealSettingsRow(theme);
    clearSettingsRowHighlight();

    expect(theme.className).toBe("");
    expect(jest.getTimerCount()).toBe(0);
  });
});
