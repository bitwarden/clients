/** The account's security stamp changed on another device, so this session was logged out. */
export class StampChangedError extends Error {
  constructor() {
    super("Stamp has changed");
    this.name = "StampChangedError";
  }
}
