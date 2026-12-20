import { SceneTemplate } from "../scene";

/** See `UserLoginCipherScene.Request` in the server's util/Seeder/Scenes. */
export type UserLoginCipherArgs = {
  userId: string;
  /** `SingleUserScene`'s `decryptedKeyB64`, which encrypts the item. */
  userKeyB64: string;
  /** Not mangled. */
  name: string;
  username?: string;
  password?: string;
  uri?: string;
  notes?: string;
};

/** See `LoginCipherScene.Result` in the server's util/Seeder/Scenes. */
export type UserLoginCipherResult = {
  cipherId: string;
};

/** A login item in a user's individual vault. */
export class UserLoginCipherScene extends SceneTemplate<
  UserLoginCipherArgs,
  UserLoginCipherResult
> {
  readonly template = "UserLoginCipherScene";
}
