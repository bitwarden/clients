import { seederAccount } from "../credentials";

/** Header the server tags created entities with, so `DELETE /seed/{playId}` can remove them. */
export const PLAY_ID_HEADER = "x-play-id";

/**
 * Body of a seed response, see `SceneResponseModel` in the server's
 * util/SeederApi/Models/Response/SeedResponseModel.cs.
 */
export type SeedResponse<TResult> = {
  /** Each requested magic string, e.g. an email, to what the server actually stored. */
  mangleMap: Record<string, string | null>;
  result: TResult;
};

/**
 * The SeederApi, called from the test runner rather than the page: it needs no proxy in
 * the web build, and its basic-auth account never reaches the browser.
 */
export class SeederApi {
  readonly url: string;
  private readonly authorization: string;

  constructor() {
    const { url, username, password } = seederAccount();
    // A trailing slash, so relative paths resolve under the URL's own path.
    this.url = `${url.replace(/\/$/, "")}/`;
    this.authorization = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
  }

  /** Runs a scene template, tagging everything it creates with the play id. */
  async seed<TArgs, TResult>(
    playId: string,
    template: string,
    args: TArgs,
  ): Promise<SeedResponse<TResult>> {
    const response = await this.send("seed", "POST", { template, arguments: args }, playId);

    return response.json();
  }

  /** Runs a read-only query template. */
  async query<TArgs, TResult>(template: string, args: TArgs): Promise<TResult> {
    const response = await this.send("query", "POST", { template, arguments: args });

    return response.json();
  }

  /** Deletes everything tagged with the play id, seeded or created through the client. */
  async destroy(playId: string): Promise<void> {
    await this.send(this.playPath(playId), "DELETE");
  }

  /** The curl command that deletes a play's data by hand, for runs that keep it. */
  destroyCommand(playId: string): string {
    return `curl -u <seeder account> -X DELETE ${new URL(this.playPath(playId), this.url)}`;
  }

  private playPath(playId: string): string {
    return `seed/${encodeURIComponent(playId)}`;
  }

  private async send(
    path: string,
    method: "POST" | "DELETE",
    body?: unknown,
    playId?: string,
  ): Promise<Response> {
    const url = new URL(path, this.url);
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Authorization: this.authorization,
          ...(body != null && { "Content-Type": "application/json" }),
          ...(playId != null && { [PLAY_ID_HEADER]: playId }),
        },
        body: body != null ? JSON.stringify(body) : undefined,
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not reach the SeederApi at ${this.url}. Is it running?\n${detail}`);
    }

    if (!response.ok) {
      // The SeederApi answers a failed scene with `{ error, details }`, which names the cause.
      throw new Error(`${response.url} failed: ${response.status} ${await response.text()}`);
    }

    return response;
  }
}
