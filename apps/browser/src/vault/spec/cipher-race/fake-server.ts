import { mock } from "jest-mock-extended";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { SyncCipherNotification } from "@bitwarden/common/models/response/notification.response";
import { SyncResponse } from "@bitwarden/common/platform/sync/sync.response";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";
import { CipherResponse } from "@bitwarden/common/vault/models/response/cipher.response";

import { PausableStep } from "./pause";
import { itemId, ItemSummary, START_TIME, summarize, USER } from "./test-data";

const NOT_FOUND = { statusCode: 404 };

export type ServerItem = { id: CipherId; revision: number; folderId?: string; deleted?: boolean };

/** The vaults on the server, shared by all contexts. Every change gets a new revision. */
export class FakeServer {
  /** How many full syncs asked for data. */
  syncRequests = 0;

  private readonly vaults = new Map<UserId, Map<CipherId, ServerItem>>();
  private revision = 0;

  constructor(private readonly replyStep: PausableStep) {}

  save(id: CipherId, userId: UserId, change: Partial<ServerItem> = {}): ServerItem {
    const vault = this.vault(userId);
    const saved = { ...vault.get(id), ...change, id, revision: ++this.revision };
    vault.set(id, saved);
    return saved;
  }

  item(id: CipherId, userId: UserId): ServerItem | undefined {
    return this.vault(userId).get(id);
  }

  delete(id: CipherId, userId: UserId): void {
    this.vault(userId).delete(id);
  }

  /** Changes an item, e.g. from another device. Returns the notification for it. */
  change(item: number): SyncCipherNotification {
    const { id, revision } = this.save(itemId(item), USER);

    return new SyncCipherNotification({
      Id: id,
      UserId: USER,
      OrganizationId: "",
      CollectionIds: [],
      RevisionDate: dateOf(revision),
    });
  }

  /** An item as a sync or a notification stores it. */
  cipherData(item: number): CipherData {
    return toCipherData(this.vault(USER).get(itemId(item))!);
  }

  /** All items of an account, as a sync stores them. */
  allCipherData(userId: UserId): Record<CipherId, CipherData> {
    const data: Record<CipherId, CipherData> = {};
    for (const item of this.vault(userId).values()) {
      data[item.id] = toCipherData(item);
    }
    return data;
  }

  items(userId: UserId): ItemSummary[] {
    return [...this.vault(userId).values()]
      .map((item) => summarize(item.id, nameOf(item.revision), item.folderId))
      .sort();
  }

  /** The API of one context. The server answers with what it has when a request arrives. */
  createApi(accountService: AccountService): ApiService {
    let activeUser = USER;
    accountService.activeAccount$.subscribe((account) => (activeUser = account?.id ?? activeUser));

    const api = mock<ApiService>();
    api.getSync.mockImplementation(async (userId) => {
      this.syncRequests++;
      const response = this.syncResponse(userId ?? activeUser);
      await this.replyStep.run();
      return response;
    });
    api.getFullCipherDetails.mockImplementation(async (id) => {
      const item = this.vault(activeUser).get(id as CipherId);
      await this.replyStep.run();
      if (item == null) {
        throw NOT_FOUND;
      }
      return toResponse(item);
    });
    return api;
  }

  private vault(userId: UserId): Map<CipherId, ServerItem> {
    const existing = this.vaults.get(userId);
    if (existing != null) {
      return existing;
    }

    const vault = new Map<CipherId, ServerItem>();
    this.vaults.set(userId, vault);
    return vault;
  }

  private syncResponse(userId: UserId): SyncResponse {
    return {
      profile: {
        id: userId,
        organizations: [],
        providers: [],
        providerOrganizations: [],
        creationDate: dateOf(0),
      },
      folders: [],
      collections: [],
      ciphers: [...this.vault(userId).values()].map(toResponse),
      sends: [],
    } as unknown as SyncResponse;
  }
}

export function toCipherData(item: ServerItem): CipherData {
  return new CipherData(toResponse(item));
}

function toResponse(item: ServerItem): CipherResponse {
  return new CipherResponse({
    Id: item.id,
    FolderId: item.folderId,
    Type: CipherType.SecureNote,
    Name: nameOf(item.revision),
    SecureNote: { Type: 0 },
    Edit: true,
    RevisionDate: dateOf(item.revision),
    CreationDate: dateOf(0),
    DeletedDate: item.deleted ? dateOf(item.revision) : null,
    Reprompt: 0,
  });
}

/** The name shows which version of an item a view has. */
function nameOf(revision: number): string {
  return `revision ${revision}`;
}

function dateOf(revision: number): string {
  return new Date(START_TIME + revision * 1000).toISOString();
}
