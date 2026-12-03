/** Ids of application menu items (apps/desktop/src/main/menu). */
export const MenuItem = Object.freeze({
  LockAll: "lockAllNow",
  Settings: "settings",
} as const);
export type MenuItem = (typeof MenuItem)[keyof typeof MenuItem];

/**
 * Clicks an application menu item, exactly as a user would. Native menus are outside
 * the renderer, so they are reached through the Electron main process.
 */
export async function clickMenuItem(driver: WebdriverIO.Browser, id: MenuItem) {
  await driver.electron.execute((electron, itemId) => {
    const item = electron.Menu.getApplicationMenu()?.getMenuItemById(itemId);
    if (item == null) {
      throw new Error(`No menu item ${itemId}`);
    }
    if (!item.enabled) {
      throw new Error(`Menu item ${itemId} is disabled`);
    }
    item.click();
  }, id);
}
