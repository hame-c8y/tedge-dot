import { Component, ElementRef, afterRenderEffect, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import {
  BuiltInActionType,
  CellRendererDefDirective,
  ColumnDirective,
  CoreModule,
  DataGridComponent,
  HeaderCellRendererDefDirective,
  type BulkActionControl,
  type Column,
  type DisplayOptions,
  type Pagination,
} from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';
import { BsDropdownModule } from 'ngx-bootstrap/dropdown';
import { TooltipDirective } from 'ngx-bootstrap/tooltip';

import type { LastValue } from '../../shared/last-values';
import { type OptionalColumn, fittingColumns } from '../../shared/layout';
import type { PointKind } from '../../shared/point-meta';
import type { PointView } from '../../shared/point-views';
import { FILTER_ORDER, type KindFilter, filterRows, kindCounts } from '../../shared/points-model';
import { EditorDrawersService } from '../drawers/editor-drawer';
import { hostWidth } from './panel-placement';

/** The kinds of In Cumulocity: the filter's label and the tag's icon. */
export const KINDS: Record<PointKind, { label: string; icon: string }> = {
  measurement: { label: gettext('Measurements'), icon: 'line-chart' },
  alarm: { label: gettext('Alarms'), icon: 'bell' },
  event: { label: gettext('Events'), icon: 'tasks' },
  parameter: { label: gettext('Parameters'), icon: 'sliders' },
  method: { label: gettext('Methods'), icon: 'play-circle' },
};
/**
 * Downloads a CSV text as `name`. It starts with a byte order mark, so that a spreadsheet reads
 * a unit such as °C as it is; the list parser drops it.
 */
export function saveCsv(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** The filters of the table: the kinds, then the points that become nothing. */
const FILTERS: Record<KindFilter, { label: string; icon: string }> = { ...KINDS, none: { label: gettext('Not sent'), icon: 'ban' } };

const PAGE_SIZE = 100;

let nextId = 0;

/** Each column's minimum width in pixels; the checkbox column takes `CHECKBOX`. */
const MIN = { point: 120, address: 90, cumulocity: 120, reporting: 120, lastValue: 90, open: 32 };
const CHECKBOX = 32;

const NO_VALUE: Record<PointKind, string> = {
  measurement: gettext('No value'),
  alarm: gettext('No alarm'),
  event: gettext('No event'),
  parameter: gettext('Not set'),
  method: gettext('Not called'),
};

/**
 * A device's points, or a library's, on the Codex data grid: what each is on the device and in
 * Cumulocity, its data reporting and, with a gateway, its last value. Kind filters and the search
 * narrow the rows; a row opens the point's panel; up and down move it, Enter opens it and Escape
 * closes it. Inherited rows come from a library and can't be selected, so Delete takes own points.
 */
@Component({
  selector: 'tdot-points-table',
  imports: [CoreModule, BsDropdownModule, TooltipDirective, DataGridComponent, ColumnDirective, CellRendererDefDirective, HeaderCellRendererDefDirective],
  host: { class: 'd-flex d-col', '(keydown)': 'onKey($event)', '(pointerdown)': 'onPointerDown($event)' },
  template: `
    <div class="d-flex a-i-center flex-wrap gap-8 p-b-8">
      <div class="input-group input-group-sm" [style.max-width.px]="narrow() ? 160 : 220">
        <input
          type="search"
          class="form-control"
          [placeholder]="'Search points' | translate"
          [attr.aria-label]="'Search points' | translate"
          [value]="term()"
          (input)="term.set($any($event.target).value)"
        />
        <span class="input-group-addon"><i c8yIcon="search"></i></span>
      </div>
      <div class="btn-group btn-group-sm tdot-kinds" role="group" [attr.aria-label]="'Filter by kind' | translate" #filterGroup>
        <button
          type="button"
          class="btn btn-default"
          [class.active]="!kind()"
          [attr.aria-pressed]="!kind()"
          [attr.aria-label]="labels() ? null : ('All' | translate)"
          (click)="kind.set(undefined)"
        >
          @if (labels()) {
            {{ 'All' | translate }}
          }
          <span class="badge m-l-4">{{ rows().length }}</span>
        </button>
        @for (k of shownKinds(); track k) {
          <button
            type="button"
            class="btn btn-default"
            [class.active]="kind() === k"
            [attr.aria-pressed]="kind() === k"
            [attr.aria-label]="filters[k].label | translate"
            [tooltip]="labels() ? '' : (filters[k].label | translate)"
            [delay]="500"
            (click)="kind.set(k)"
          >
            <i [c8yIcon]="filters[k].icon"></i>
            @if (labels()) {
              {{ filters[k].label | translate }}
            }
            <span class="badge m-l-4">{{ counts()[k] }}</span>
          </button>
        }
      </div>
      @if (!narrow() && !readonly()) {
        <div class="m-l-auto d-flex gap-8">
          <div class="dropdown" dropdown container="body">
            <button type="button" class="btn btn-default btn-sm dropdown-toggle" dropdownToggle aria-haspopup="true">
              <i c8yIcon="plus-circle"></i> {{ 'Add points' | translate }} <span class="caret"></span>
            </button>
            <ul class="dropdown-menu dropdown-menu-right" *dropdownMenu role="menu">
              <li role="menuitem"><button type="button" (click)="add.emit()">{{ 'Add point' | translate }}</button></li>
              @if (canBrowse()) {
                <li role="menuitem"><button type="button" (click)="addFromNamespace.emit()">{{ 'From namespace' | translate }}</button></li>
              }
            </ul>
          </div>
          <button type="button" class="btn btn-default btn-sm" [disabled]="!rows().length" (click)="exportList.emit()">
            <i c8yIcon="download"></i> {{ 'Export' | translate }}
          </button>
        </div>
      }
    </div>

    <!-- One tab stop for the rows: Enter opens a point, up and down move it (onKey). -->
    <div class="flex-grow tdot-points-grid" tabindex="0" role="group" [attr.aria-label]="'Points' | translate" [attr.aria-describedby]="hintId" #grid>
      <span class="sr-only" [id]="hintId">{{ 'Enter opens a point, arrow keys move' | translate }}</span>
      <span class="sr-only" aria-live="polite">{{ announcement() }}</span>
      <c8y-data-grid
        [title]="''"
        [columns]="columns()"
        [rows]="shown()"
        [pagination]="pagination"
        [displayOptions]="displayOptions()"
        [selectable]="!readonly()"
        [selectionPrimaryKey]="'key'"
        [bulkActionControls]="bulkActions"
        [showSearch]="false"
        [hideReload]="true"
        [configureColumnsEnabled]="false"
        (rowClick)="onRowClick($any($event))"
        (itemsSelect)="onSelect($any($event))"
      >
        <c8y-column name="point">
          <ng-container *c8yCellRendererDef="let context">
            <span
              class="d-flex a-i-center min-width-0"
              [attr.data-point]="context.item.key"
              [attr.data-point-id]="context.item.id"
              [attr.aria-current]="context.item.key === openKey() ? 'true' : null"
              [class.tdot-row-open]="context.item.key === openKey()"
              [class.tdot-row-inherited]="context.item.inherited"
            >
              @if (context.item.library) {
                <i class="m-r-4 text-muted" [c8yIcon]="'book'" [title]="(context.item.inherited ? 'From ' : 'Overrides ') + context.item.library"></i>
              }
              <span class="min-width-0">
                <span class="d-block text-truncate" [class.text-muted]="context.item.disabled" [title]="context.item.id">
                  {{ context.item.id }}
                  @if (errorKeys().has(context.item.key)) {
                    <i class="text-danger m-l-4" c8yIcon="exclamation-circle" role="img" [attr.aria-label]="'Has problems' | translate"></i>
                  }
                </span>
                <small class="d-block text-muted text-truncate">{{ context.item.disabled ? ('Disabled' | translate) : context.item.sub }}</small>
              </span>
            </span>
          </ng-container>
        </c8y-column>
        <c8y-column name="address">
          <ng-container *c8yCellRendererDef="let context">
            <span class="text-monospace small text-truncate" [title]="context.item.address">{{ context.item.address }}</span>
          </ng-container>
        </c8y-column>
        <c8y-column name="cumulocity">
          <ng-container *c8yCellRendererDef="let context">
            <span class="d-flex flex-wrap gap-4 min-width-0">
              @for (t of context.item.tags; track $index) {
                <span class="tag tag--default text-truncate" [title]="t.text">
                  <i class="m-r-4" [c8yIcon]="iconOf(t.kind)"></i>{{ t.text }}
                  @if (t.severity) {
                    <!-- A colored mark beside the severity: orange text on the tag would be 2:1. -->
                    <span class="m-l-4 text-nowrap">
                      <span [class]="severityClass(t.severity)"><i c8yIcon="circle" aria-hidden="true"></i></span>
                      {{ t.severity | titlecase }}
                    </span>
                  }
                </span>
              } @empty {
                <span class="text-muted">{{ 'Nothing' | translate }}</span>
              }
            </span>
          </ng-container>
        </c8y-column>
        <c8y-column name="reporting">
          <ng-container *c8yCellRendererDef="let context">
            <span class="min-width-0">
              <span class="d-block text-truncate">{{ context.item.read }}</span>
              <small class="d-block text-muted text-truncate">{{ context.item.transmit }}</small>
            </span>
          </ng-container>
        </c8y-column>
        <c8y-column name="lastValue">
          <ng-container *c8yCellRendererDef="let context">
            @if (lastValues()?.get(context.item.key)?.[0]; as v) {
              <span class="min-width-0">
                <span class="d-block text-truncate" [title]="v.text">{{ v.text }}</span>
                @if (v.time) {
                  <small class="d-block text-muted">{{ v.time | c8yDate: 'mediumTime' }}</small>
                }
              </span>
            } @else {
              <span class="text-muted">{{ noValue(context.item.kinds) | translate }}</span>
            }
          </ng-container>
        </c8y-column>
        <c8y-column name="open">
          <!-- An empty header would show the column's name. -->
          <ng-container *c8yHeaderCellRendererDef>&nbsp;</ng-container>
          <ng-container *c8yCellRendererDef="let context">
            <i [c8yIcon]="'chevron-right'" class="text-muted" aria-hidden="true"></i>
          </ng-container>
        </c8y-column>
        <c8y-ui-empty-state
          [icon]="rows().length ? 'search' : 'list'"
          [title]="(rows().length ? 'No matching points' : 'No points') | translate"
          [horizontal]="true"
        ></c8y-ui-empty-state>
      </c8y-data-grid>
    </div>
  `,
  // The grid is another component, so the rules for its rows and header reach in with ::ng-deep,
  // scoped to this table. The open point's row carries the theme's active colors, and inherited
  // rows have no checkbox, as only own points can be deleted. The toolbar above the grid searches
  // and filters: the grid's own search and empty title are hidden, and its header takes room only
  // while it shows the bulk actions of a selection.
  styles: [
    `
      .tdot-points-grid:focus-visible {
        outline: 2px solid var(--c8y-form-control-border-color-focus);
        outline-offset: 2px;
      }
      /* The kind filters wrap when even their icons don't fit on one line. */
      .tdot-kinds {
        display: flex;
        flex-wrap: wrap;
        max-width: 100%;
      }
      .tdot-kinds > .btn {
        flex: none;
      }
      :host ::ng-deep tr:has(.tdot-row-open) > td {
        background-color: var(--c8y-component-background-active);
      }
      :host ::ng-deep tr:has(.tdot-row-open) > td:first-child {
        box-shadow: inset 3px 0 0 var(--c8y-component-color-active);
      }
      :host ::ng-deep tr:has(.tdot-row-inherited) > td[data-type='icon'] .c8y-checkbox {
        visibility: hidden;
      }
      /* Codex shows a search group with display: flex !important. */
      :host ::ng-deep .data-grid__search-input,
      :host ::ng-deep .table-data-grid-header > .h4 {
        display: none !important;
      }
      /* The grid centers its empty state in a quarter of the width, too narrow beside the panel. */
      :host ::ng-deep div:has(> c8y-ui-empty-state) {
        width: auto;
      }
      :host ::ng-deep .table-data-grid-header:not(:has(.table-data-grid-header-bulk-actions)) {
        min-height: 0;
      }
      /* The column headers stick below the grid header, 56px in Codex, so at 0 while it is empty. */
      :host ::ng-deep .table-data-grid-scroll:not(:has(.table-data-grid-header-bulk-actions)) .table.table-data-grid thead > tr > th {
        top: 0;
      }
    `,
  ],
})
export class PointsTableComponent {
  private readonly drawers = inject(EditorDrawersService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly grid = viewChild(DataGridComponent);
  private readonly filterGroup = viewChild<ElementRef<HTMLElement>>('filterGroup');
  /** The table's width, and the width the kind filters took the last time they had labels. */
  private readonly width = hostWidth();
  private readonly labelledWidth = signal(0);

  readonly rows = input.required<readonly PointView[]>();
  /** The panel is open: the table shows the point and In Cumulocity only. */
  readonly narrow = input(false);
  readonly openKey = input<string>();
  readonly errorKeys = input<ReadonlySet<string>>(new Set());
  /** With a gateway: the last values by row key. Without, the column doesn't show. */
  readonly lastValues = input<ReadonlyMap<string, readonly LastValue[]>>();
  /** OPC UA: points can come from a namespace file. */
  readonly canBrowse = input(false);
  readonly readonly = input(false);
  /** Asks before the selected own points are removed; resolves with whether they were. */
  readonly confirmRemove = input<(keys: string[]) => Promise<boolean>>(() => Promise.resolve(false));

  readonly open = output<string | undefined>();
  /** Enter on the open point: go to its panel. */
  readonly enterPanel = output<void>();
  readonly add = output<void>();
  readonly addFromNamespace = output<void>();
  readonly exportList = output<void>();

  readonly kinds = KINDS;
  readonly filters = FILTERS;
  readonly kind = signal<KindFilter | undefined>(undefined);
  readonly term = signal('');
  readonly pagination: Pagination = { pageSize: PAGE_SIZE, currentPage: 1 };
  readonly hintId = `tdot-points-hint-${nextId++}`;
  /** The point Enter opens: the one opened last while it shows, else the first. */
  private lastKey: string | undefined;
  /** Read out when a point opens or the arrows move to another: its id and place. */
  readonly announcement = computed(() => {
    const rows = this.shown();
    const at = rows.findIndex(r => r.key === this.openKey());
    return at < 0 ? '' : `${rows[at].id}, ${at + 1} / ${rows.length}`;
  });
  /** The kind filters show their labels while the panel is closed and they fit; else a tooltip. */
  readonly labels = computed(() => !this.narrow() && this.width() >= this.labelledWidth());

  readonly counts = computed(() => kindCounts(this.rows()));
  /** The kinds the device has, so a filter never shows an empty table. */
  readonly shownKinds = computed(() => FILTER_ORDER.filter(k => this.counts()[k] > 0));
  readonly shown = computed(() => filterRows(this.rows(), this.kind(), this.term()) as PointView[]);
  readonly displayOptions = computed<DisplayOptions>(() => ({
    striped: false,
    bordered: false,
    gridHeader: true,
    filter: false,
    hover: true,
    footer: this.shown().length > PAGE_SIZE,
  }));
  readonly columns = computed<Column[]>(() => {
    // Beside the panel only Point and In Cumulocity show; else what fits, giving up Last value,
    // then Data reporting, then Address (shared/layout.ts).
    const present = new Set<OptionalColumn>(this.narrow() ? [] : ['address', 'reporting', ...(this.lastValues() ? ['lastValue' as const] : [])]);
    const base = MIN.point + MIN.cumulocity + MIN.open + (this.readonly() ? 0 : CHECKBOX);
    const shown = fittingColumns(this.width(), base, MIN, present);
    // The cells render the row, so only the first column has a path: the grid's client-side
    // search keeps a row when a path's value converts with toString(), and parsed TOML tables,
    // such as row.point, have no prototype.
    const column = (name: string, header: string, size: string, visible = true): Column => ({
      name,
      header,
      ...(name === 'point' ? { path: 'key' } : {}),
      gridTrackSize: size,
      visible,
      sortable: false,
      filterable: false,
      resizable: false,
    });
    return [
      // The minimums fit all columns in a gateway tab's pane at 1440 px.
      column('point', gettext('Point'), `minmax(${MIN.point}px, 2fr)`),
      column('address', gettext('Address'), `minmax(${MIN.address}px, 1.5fr)`, shown.has('address')),
      column('cumulocity', gettext('In Cumulocity'), `minmax(${MIN.cumulocity}px, 2.5fr)`),
      column('reporting', gettext('Data reporting'), `minmax(${MIN.reporting}px, 2fr)`, shown.has('reporting')),
      column('lastValue', gettext('Last value'), `minmax(${MIN.lastValue}px, 1.5fr)`, shown.has('lastValue')),
      column('open', '', `${MIN.open}px`),
    ];
  });

  readonly bulkActions: BulkActionControl[] = [
    {
      type: BuiltInActionType.Delete,
      callback: (ids: string[]) => void this.remove(ids),
    },
  ];

  constructor() {
    // While the labels show, measure them, so they give way to icons when the table is narrower.
    afterRenderEffect(() => {
      this.shownKinds();
      this.counts();
      const group = this.filterGroup()?.nativeElement;
      if (this.labels() && group) {
        // The filters wrap, so their width on one line is the sum of the buttons'.
        this.labelledWidth.set([...group.children].reduce((sum, b) => sum + (b as HTMLElement).offsetWidth, 0));
      }
    });
    effect(() => {
      const key = this.openKey();
      if (key) {
        this.lastKey = key;
      }
    });
    // The grid names every row's checkbox "Selected"; name it after the row's point instead.
    afterRenderEffect(() => {
      this.shown();
      this.columns();
      for (const row of this.host.nativeElement.querySelectorAll('tbody tr')) {
        const id = row.querySelector<HTMLElement>('[data-point-id]')?.dataset['pointId'];
        const box = row.querySelector('input[type="checkbox"]');
        if (id && box && box.getAttribute('aria-label') !== id) {
          box.setAttribute('aria-label', id);
        }
      }
    });
    // A filter that hides every row of a kind the device no longer has falls back to All.
    effect(() => {
      const kind = this.kind();
      if (kind && !this.counts()[kind]) {
        this.kind.set(undefined);
      }
    });
  }

  /** What the Last value cell says when Cumulocity has nothing for the point's first kind. */
  noValue(kinds: readonly PointKind[]): string {
    return NO_VALUE[kinds[0]] ?? gettext('Not sent');
  }

  iconOf(kind: PointKind): string {
    return KINDS[kind]?.icon ?? 'circle';
  }

  severityClass(severity: string): string {
    return { critical: 'text-danger', major: 'text-warning', minor: 'text-info', warning: 'text-info' }[severity.toLowerCase()] ?? '';
  }

  /** Where the last press in the table began: on a row's checkbox, the click only selects. */
  private pressedCheckbox = false;

  onPointerDown(event: PointerEvent): void {
    this.pressedCheckbox = !!(event.target as Element | null)?.closest('td[data-type="icon"], .c8y-checkbox');
  }

  onRowClick(row: PointView): void {
    if (this.pressedCheckbox) {
      return;
    }
    this.open.emit(row.key);
    this.focus();
  }

  /** Puts the focus on the rows, where Enter and the arrow keys work. */
  focus(): void {
    this.host.nativeElement.querySelector<HTMLElement>('.tdot-points-grid')?.focus({ preventScroll: true });
  }

  /** Inherited rows can't be selected: their checkbox is hidden, and Select all leaves them out. */
  onSelect(keys: string[]): void {
    const inherited = this.rows().filter(r => r.inherited && keys.includes(r.key));
    if (inherited.length) {
      this.grid()?.setItemsSelected(inherited, false);
    }
  }

  /** The row before or after `key` among the rows the filters show, for the panel's arrows. */
  neighbour(key: string | undefined, step: -1 | 1): string | undefined {
    const rows = this.shown();
    const at = rows.findIndex(r => r.key === key);
    return at < 0 ? undefined : rows[at + step]?.key;
  }

  private async remove(keys: string[]): Promise<void> {
    const own = keys.filter(k => this.rows().some(r => r.key === k && !r.inherited));
    if (own.length && (await this.confirmRemove()(own))) {
      this.grid()?.setAllItemsSelected(false);
    }
  }

  /**
   * Up and down move the open point; Enter opens the point opened last, or the first one, and on an
   * open point goes to its panel; Escape closes the panel.
   */
  onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (this.drawers.isOpen() || target.closest('input, select, textarea, .dropdown-menu, button')) {
      return;
    }
    const rows = this.shown();
    const at = rows.findIndex(r => r.key === this.openKey());
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const next = rows[Math.min(rows.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))];
      if (next) {
        event.preventDefault();
        this.open.emit(next.key);
      }
    } else if (event.key === 'Enter' && at >= 0) {
      event.preventDefault();
      this.enterPanel.emit();
    } else if (event.key === 'Enter' && rows.length) {
      event.preventDefault();
      this.open.emit(rows.find(r => r.key === this.lastKey)?.key ?? rows[0].key);
    } else if (event.key === 'Escape' && this.openKey()) {
      event.preventDefault();
      this.open.emit(undefined);
    }
  }
}
