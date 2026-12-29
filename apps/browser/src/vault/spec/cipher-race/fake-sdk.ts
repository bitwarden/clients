import { mock } from "jest-mock-extended";

import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherSdkService } from "@bitwarden/common/vault/abstractions/cipher-sdk.service";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { ENCRYPTED_CIPHERS } from "@bitwarden/common/vault/services/key-state/ciphers.state";
import { StateProvider } from "@bitwarden/state";

import { FakeServer, ServerItem, toCipherData } from "./fake-server";
import { PausableStep } from "./pause";

/**
 * The SDK's server writes of one context. Like the SDK, a write updates the server first, then the
 * context's encrypted ciphers through a `RepositoryRecord`.
 */
export class FakeSdk {
  constructor(
    private readonly server: FakeServer,
    private readonly writeStep: PausableStep,
    private readonly stateProvider: StateProvider,
  ) {}

  createService(): CipherSdkService {
    const service = mock<CipherSdkService>();

    service.createWithServer.mockImplementation((view, userId) => this.saveView(view, userId));
    service.updateWithServer.mockImplementation((view, userId) => this.saveView(view, userId));
    service.updateUserFieldsWithServer.mockImplementation((view, userId) =>
      this.saveView(view, userId),
    );
    service.moveManyWithServer.mockImplementation((ids, folderId, userId) =>
      this.move(ids, folderId ?? undefined, userId),
    );

    service.deleteWithServer.mockImplementation((id, userId) => this.delete([id], userId));
    service.deleteManyWithServer.mockImplementation((ids, userId) => this.delete(ids, userId));

    service.softDeleteWithServer.mockImplementation((id, userId) =>
      this.saveAll([id], userId, { deleted: true }),
    );
    service.softDeleteManyWithServer.mockImplementation((ids, userId) =>
      this.saveAll(ids, userId, { deleted: true }),
    );

    service.restoreWithServer.mockImplementation((id, userId) =>
      this.saveAll([id], userId, { deleted: false }),
    );
    service.restoreManyWithServer.mockImplementation((ids, userId) =>
      this.saveAll(ids, userId, { deleted: false }),
    );

    return service;
  }

  private async saveView(view: CipherView, userId: UserId): Promise<CipherView> {
    await this.saveAll([view.id], userId, { folderId: view.folderId ?? undefined });
    return view;
  }

  private async saveAll(ids: string[], userId: UserId, change: Partial<ServerItem>): Promise<void> {
    await this.writeStep.run();

    const saved = ids.map((id) => this.server.save(id as CipherId, userId, change));
    await this.store(saved, userId);
  }

  private async move(ids: string[], folderId: string | undefined, userId: UserId): Promise<void> {
    await this.writeStep.run();

    const moved: ServerItem[] = [];
    for (const id of ids as CipherId[]) {
      const current = this.server.item(id, userId);
      // Moving to the folder an item is already in changes nothing, its revision date included.
      if (current != null && current.folderId === folderId) {
        moved.push(current);
        continue;
      }

      moved.push(this.server.save(id, userId, { folderId }));
    }
    await this.store(moved, userId);
  }

  private async delete(ids: string[], userId: UserId): Promise<void> {
    await this.writeStep.run();

    for (const id of ids as CipherId[]) {
      this.server.delete(id, userId);
    }
    await this.updateStored(userId, (ciphers) => {
      for (const id of ids as CipherId[]) {
        delete ciphers[id];
      }
    });
  }

  private async store(items: ServerItem[], userId: UserId): Promise<void> {
    await this.updateStored(userId, (ciphers) => {
      for (const item of items) {
        ciphers[item.id] = asRead(toCipherData(item));
      }
    });
  }

  private async updateStored(
    userId: UserId,
    change: (ciphers: Record<CipherId, CipherData>) => void,
  ): Promise<void> {
    await this.stateProvider.getUser(userId, ENCRYPTED_CIPHERS).update((current) => {
      const ciphers = { ...(current ?? {}) };
      change(ciphers);
      return ciphers;
    });
  }
}

/** A `CipherData` as it comes back from storage. */
function asRead(data: CipherData): CipherData {
  return CipherData.fromJSON(JSON.parse(JSON.stringify(data)));
}
