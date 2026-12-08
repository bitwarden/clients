import { DestroyRef, Injectable, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  BehaviorSubject,
  Observable,
  catchError,
  from,
  merge,
  of,
  startWith,
  switchMap,
  tap,
} from "rxjs";

import {
  AccessEventService,
  AccessRequestHistoryPage,
  AccessRequestHistoryQuery,
  AccessRequestView,
  ApprovalSdkService,
} from "@bitwarden/bit-pam";
import {
  AccessNameResolverService,
  MyAccessRequestRow,
  buildMyAccessRequestRows,
} from "@bitwarden/bit-pam-components";
import { uuidAsString } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

/** Requests asked of the server per read; it clamps a larger size itself. */
const READ_PAGE_SIZE = 100;

/** An unfiltered read: every status, collection and requester. */
function query(page: number): AccessRequestHistoryQuery {
  return {
    page,
    pageSize: READ_PAGE_SIZE,
    statuses: [],
    collectionIds: [],
    requesterIds: [],
  };
}

type ReadResult =
  { rows: MyAccessRequestRow[]; cipherById: Map<string, CipherView> } | { error: unknown };

/**
 * Every ended request the caller can see, their own and those on collections they manage, read
 * from the server's paged history and joined into one list. The desktop History tab filters and
 * sorts on the client, so it reads all of the pages rather than one. Reads again on every access
 * push. Provided on the tab, so nothing reads while it is closed.
 */
@Injectable()
export class PamHistoryService {
  private readonly approvalApi = inject(ApprovalSdkService);
  private readonly nameResolver = inject(AccessNameResolverService);
  private readonly accessEvents = inject(AccessEventService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _rows$ = new BehaviorSubject<MyAccessRequestRow[]>([]);
  private readonly _cipherById$ = new BehaviorSubject<Map<string, CipherView>>(new Map());
  private readonly _loading$ = new BehaviorSubject<boolean>(true);
  private readonly _loadError$ = new BehaviorSubject<unknown | null>(null);

  readonly rows$: Observable<MyAccessRequestRow[]> = this._rows$.asObservable();
  readonly cipherById$: Observable<Map<string, CipherView>> = this._cipherById$.asObservable();
  /** True until the first read lands. A push's re-read keeps the rows on screen. */
  readonly loading$: Observable<boolean> = this._loading$.asObservable();
  readonly loadError$: Observable<unknown | null> = this._loadError$.asObservable();

  constructor() {
    merge(this.accessEvents.accessChanged$(), this.accessEvents.approverInboxChanged$())
      .pipe(
        startWith(undefined),
        switchMap(() =>
          from(this.readAll()).pipe(catchError((error: unknown) => of<ReadResult>({ error }))),
        ),
        tap((result) => {
          if ("error" in result) {
            this._loadError$.next(result.error);
          } else {
            this._loadError$.next(null);
            this._rows$.next(result.rows);
            this._cipherById$.next(result.cipherById);
          }
          this._loading$.next(false);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private async readAll(): Promise<ReadResult> {
    const requests: AccessRequestView[] = [];
    let page: AccessRequestHistoryPage;
    let index = 0;
    do {
      page = await this.approvalApi.listHistory(query(index));
      requests.push(...page.requests);
      index += 1;
    } while (page.requests.length > 0 && requests.length < page.total);

    const names = await this.nameResolver.resolveNames(
      requests.map((request) => ({
        cipherId: uuidAsString(request.cipherId),
        collectionId: uuidAsString(request.collectionId),
      })),
    );
    return { rows: buildMyAccessRequestRows(requests, names), cipherById: names.cipherById };
  }
}
