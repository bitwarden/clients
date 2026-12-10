// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import {
  Component,
  computed,
  EventEmitter,
  Input,
  Output,
  OnInit,
  signal,
  viewChild,
} from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import { catchError, concatMap, map, Observable, of, Subject, switchMap, takeUntil } from "rxjs";

import { NoResults } from "@bitwarden/assets/svg";
import { ProjectListView } from "@bitwarden/bit-sm";
import {
  getOrganizationById,
  OrganizationService,
} from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import {
  BitTableV2Component,
  defineTable,
  DialogRef,
  DialogService,
  SelectionConfig,
  TableDataSource,
  ToastService,
} from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";
import { openEntityEventsDialog } from "@bitwarden/web-vault/app/dirt/event-logs/components/entity-events/entity-events.component";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "sm-projects-list-v2",
  templateUrl: "./projects-list-v2.component.html",
  standalone: false,
})
export class ProjectsListV2Component implements OnInit {
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input()
  get projects(): ProjectListView[] {
    return this._projects;
  }
  set projects(projects: ProjectListView[]) {
    this.tableRef()?.selectionModel()?.clear();
    this._projects = projects;
    this.rows.set(projects ?? []);
  }
  private _projects: ProjectListView[];
  protected viewEventsAllowed$: Observable<boolean>;
  protected isAdmin$: Observable<boolean>;
  private destroy$: Subject<void> = new Subject<void>();

  readonly noItemsIcon = NoResults;

  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input() showMenus?: boolean = true;

  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input()
  set search(search: string) {
    this.tableRef()?.selectionModel()?.clear();
    this.searchTerm.set(search ?? "");
  }

  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-output-emitter-ref
  @Output() editProjectEvent = new EventEmitter<string>();
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-output-emitter-ref
  @Output() deleteProjectEvent = new EventEmitter<ProjectListView[]>();
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-output-emitter-ref
  @Output() newProjectEvent = new EventEmitter();

  private readonly tableRef = viewChild<BitTableV2Component<ProjectListView>>(BitTableV2Component);
  private readonly rows = signal<ProjectListView[]>([]);
  private readonly searchTerm = signal("");
  protected readonly table = defineTable<ProjectListView, "actions">(this.rows);
  protected readonly selectionConfig: SelectionConfig<ProjectListView> = { multiple: true };
  protected readonly selected = signal<readonly ProjectListView[]>([]);
  protected readonly hasWriteAccessOnSelected = computed(() =>
    this.selected().some((project) => project.write),
  );
  protected readonly filter = (row: ProjectListView) =>
    TableDataSource.simpleStringFilter(this.searchTerm())(row);

  constructor(
    private i18nService: I18nService,
    private platformUtilsService: PlatformUtilsService,
    private toastService: ToastService,
    private dialogService: DialogService,
    private organizationService: OrganizationService,
    private activatedRoute: ActivatedRoute,
    private accountService: AccountService,
    private logService: LogService,
  ) {}

  ngOnInit(): void {
    this.viewEventsAllowed$ = this.activatedRoute.params.pipe(
      concatMap((params) =>
        getUserId(this.accountService.activeAccount$).pipe(
          switchMap((userId) =>
            this.organizationService
              .organizations$(userId)
              .pipe(getOrganizationById(params.organizationId)),
          ),
        ),
      ),
      map((org) => org.canAccessEventLogs),
      catchError((error: unknown) => {
        if (typeof error === "string") {
          this.toastService.showToast({
            message: error,
            variant: "error",
            title: "",
          });
        } else {
          this.logService.error(error);
        }
        return of(false);
      }),
      takeUntil(this.destroy$),
    );
  }

  deleteProject(projectId: string) {
    this.deleteProjectEvent.emit(this.projects.filter((p) => p.id == projectId));
  }

  readonly bulkDeleteProjects = () => {
    if (this.selected().length >= 1) {
      this.deleteProjectEvent.emit([...this.selected()]);
    } else {
      this.toastService.showToast({
        variant: "error",
        title: this.i18nService.t("errorOccurred"),
        message: this.i18nService.t("nothingSelected"),
      });
    }
  };

  openEventsDialog = (project: ProjectListView): DialogRef<void> =>
    openEntityEventsDialog(this.dialogService, {
      data: {
        name: project.name,
        organizationId: project.organizationId,
        entityId: project.id,
        entity: "project",
      },
    });

  copyProjectUuidToClipboard(id: string) {
    this.platformUtilsService.copyToClipboard(id);
    this.platformUtilsService.showToast(
      "success",
      null,
      this.i18nService.t("valueCopied", this.i18nService.t("projectId")),
    );
  }
}
