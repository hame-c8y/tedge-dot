import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { CoreModule } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';

import type { Config } from '../../generated/config-builder';
import type { PointSource } from '../../shared/add-device';
import { type ParsedList, listTemplate } from '../../shared/point-list';
import { type PointKind, VALUE_NEEDED, alarmNeedsValue, kindsOf } from '../../shared/point-meta';
import { newPointSub } from '../../shared/point-views';
import { pointAddress } from '../../shared/points-model';
import { listedRows } from '../../shared/scan-points';
import { kindChoices } from '../../shared/suggest';
import { saveCsv } from './save-csv';

/** The sources of new points, as Add device and the points table's Add points name them. */
export const SOURCE_LABELS: Record<PointSource, string> = {
  server: gettext('Browse server'),
  library: gettext('Library'),
  list: gettext('Paste a list'),
};

const KIND_LABEL: Record<PointKind, string> = {
  measurement: gettext('Measurement'),
  alarm: gettext('Alarm'),
  event: gettext('Event'),
  parameter: gettext('Parameter'),
  method: gettext('Method'),
};

/** "Measurement", "Alarm, Measurement" or "Not sent". */
function kindText(point: Config): string {
  const kinds = kindsOf(point);
  return kinds.length ? kinds.map(k => KIND_LABEL[k]).join(', ') : 'Not sent';
}

/** A point a source gives: `base` as the source has it, `point` as the kind sets it up. */
export interface NewPoint {
  key: string;
  base: Config;
  point: Config;
  kind?: PointKind;
  /** The kind is a suggestion that can be changed. */
  editable: boolean;
}

/** A long address breaks, so that the columns after it stay in a narrow drawer. */
const ADDRESS_WRAPS = 'td.text-monospace { overflow-wrap: anywhere; }';
/** Room for the longest kind, Measurement, which the address column would squeeze. */
const KIND_FITS = '.tdot-kind { min-width: 9.5em; }';

/** Rows shown at a time: a folder can give thousands of points, each with a field and a select. */
const PAGE = 100;

let nextTableId = 0;

/** The points a source gives, before they are in the file: what each is and what it becomes. */
@Component({
  selector: 'tdot-new-points',
  imports: [CoreModule],
  styles: [ADDRESS_WRAPS, KIND_FITS],
  template: `
    @if (fromScan()) {
      <div class="d-flex a-i-center flex-wrap gap-8 m-b-8">
        <span role="status">{{ points().length }} {{ (points().length === 1 ? 'point' : 'points') | translate }}</span>
        @if (problems().size; as n) {
          <button type="button" class="btn btn-link btn-sm p-0 text-danger" [attr.aria-pressed]="onlyProblems()" (click)="onlyProblems.set(!onlyProblems())">
            <i c8yIcon="exclamation-circle"></i> {{ n }} {{ (n === 1 ? 'ID to change' : 'IDs to change') | translate }}
          </button>
          @if (onlyProblems()) {
            <button type="button" class="btn btn-link btn-sm p-0" (click)="onlyProblems.set(false)">{{ 'Show all' | translate }}</button>
          }
        }
      </div>
    }
    <table class="table table-condensed small">
      <thead>
        <tr>
          <th>{{ 'Point' | translate }}</th>
          <th>{{ 'Address' | translate }}</th>
          <th>{{ 'In Cumulocity' | translate }}</th>
          @if (notes()?.size) {
            <th>{{ 'On the device already' | translate }}</th>
          }
          @if (fromScan()) {
            <th><span class="sr-only">{{ 'Remove' | translate }}</span></th>
          }
        </tr>
      </thead>
      <tbody>
        @for (p of shown(); track p.key) {
          @let problem = problems().get(p.key);
          <tr (focusin)="editing.set(p.key)" (focusout)="leaveRow($event, p.key)">
            <td>
              @if (fromScan()) {
                <div class="form-group m-b-0" [class.has-error]="!!problem">
                  <input
                    class="form-control input-sm"
                    [value]="p.point['id'] ?? ''"
                    [attr.aria-label]="('ID of' | translate) + ' ' + nameOf(p)"
                    [attr.aria-invalid]="!!problem"
                    [attr.aria-describedby]="problem ? tableId + '-' + $index : null"
                    (input)="idChange.emit({ key: p.key, id: $any($event.target).value })"
                  />
                  @if (problem) {
                    <small class="d-block text-danger" [id]="tableId + '-' + $index">{{ problem | translate }}</small>
                  }
                </div>
              } @else {
                {{ p.point['id'] }}
              }
              <small class="d-block text-muted">{{ sub(p.point) }}</small>
            </td>
            <td class="text-monospace">{{ address(p.point) }}</td>
            <td>
              @if (p.editable && editable()) {
                <div class="c8y-select-wrapper tdot-kind">
                  <select class="form-control input-sm" [attr.aria-label]="('In Cumulocity' | translate) + ', ' + nameOf(p)" (change)="kindChange.emit({ key: p.key, kind: $any($event.target).value })">
                    @for (k of choices(p.base); track k) {
                      <option [value]="k" [selected]="k === p.kind">{{ kindLabel[k] | translate }}</option>
                    }
                  </select>
                </div>
              } @else {
                {{ kinds(p.point) | translate }}
              }
              @if (needsValue(p.point)) {
                <small class="d-block text-warning-dark">{{ valueNeeded | translate }}</small>
              }
            </td>
            @if (notes()?.size) {
              <td>{{ notes()!.get(p.point['id']) }}</td>
            }
            @if (fromScan()) {
              <td class="text-right">
                <button type="button" class="btn btn-dot btn-dot--danger" data-tdot-remove [attr.aria-label]="('Remove' | translate) + ' ' + nameOf(p)" [title]="'Remove' | translate" (click)="removeRow($index, p.key)">
                  <i c8yIcon="minus-circle"></i>
                </button>
              </td>
            }
          </tr>
        }
      </tbody>
    </table>
    @if (listed().length > shown().length) {
      <button type="button" class="btn btn-default btn-sm" (click)="showMore()">
        {{ 'Show more' | translate }} <span class="text-muted">· {{ shown().length }} {{ 'of' | translate }} {{ listed().length }}</span>
      </button>
    }
  `,
})
export class NewPointsComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly protocol = input.required<string>();
  readonly points = input.required<readonly NewPoint[]>();
  /** Whether a suggested kind can be changed here. */
  readonly editable = input(false);
  /** What happens at the ids the device has already, by id. */
  readonly notes = input<ReadonlyMap<string, string>>();
  /** Points from a namespace file: the ID is a field, each row can go, and IDs to change are marked. */
  readonly fromScan = input(false);
  /** Why an ID has to change, by key. */
  readonly problems = input<ReadonlyMap<string, string>>(new Map());
  readonly kindChange = output<{ key: string; kind: PointKind }>();
  readonly idChange = output<{ key: string; id: string }>();
  readonly remove = output<string>();

  readonly tableId = `tdot-new-points-${nextTableId++}`;
  readonly limit = signal(PAGE);
  readonly onlyProblems = signal(false);
  /** The row the focus is in: with only the IDs to change, it stays while its ID is fixed. */
  readonly editing = signal<string | undefined>(undefined);
  readonly listed = computed(() => listedRows(this.points(), this.problems(), this.onlyProblems(), this.editing()));
  readonly shown = computed(() => this.listed().slice(0, this.limit()));

  readonly kindLabel = KIND_LABEL;
  readonly kinds = kindText;
  readonly choices = kindChoices;
  readonly sub = newPointSub;
  readonly needsValue = alarmNeedsValue;
  readonly valueNeeded = VALUE_NEEDED;
  readonly address = (point: Config) => pointAddress(this.protocol(), point);

  constructor() {
    // With no ID to change left, all rows show again once the focus leaves the row just fixed: past
    // the first page of all rows, it would go while the user still types.
    effect(() => {
      if (!this.problems().size && !this.editing()) {
        untracked(() => this.onlyProblems.set(false));
      }
    });
  }

  /** The next rows; the focus goes to the first of them, as the button may go. */
  showMore(): void {
    const first = this.shown().length;
    this.limit.set(this.limit() + PAGE);
    afterNextRender(
      () => {
        const row = this.host.nativeElement.querySelectorAll<HTMLElement>('tbody tr')[first];
        const control = row?.querySelector<HTMLElement>('input, select, button');
        if (row && !control) {
          row.tabIndex = -1;
        }
        (control ?? row)?.focus();
      },
      { injector: this.injector }
    );
  }

  /**
   * Removes a row; the focus goes to the Remove of the row that takes its place, or of the one before.
   * With only the IDs to change shown, the last of them gone shows all rows: then the row that takes
   * its place among all.
   */
  removeRow(index: number, key: string): void {
    const filtered = this.onlyProblems();
    const position = filtered ? this.points().findIndex(p => p.key === key) : index;
    // A row removed with the focus in it fires no focusout in every browser: it no longer counts as edited.
    if (this.editing() === key) {
      this.editing.set(undefined);
    }
    this.remove.emit(key);
    afterNextRender(
      () => {
        const buttons = this.host.nativeElement.querySelectorAll<HTMLButtonElement>('button[data-tdot-remove]');
        const at = filtered && !this.onlyProblems() ? position : index;
        (buttons[at] ?? buttons[Math.min(at, buttons.length) - 1])?.focus();
      },
      { injector: this.injector }
    );
  }

  /** The focus left a row: unless it went to another field of the row, the row no longer counts as edited. */
  leaveRow(event: FocusEvent, key: string): void {
    const next = event.relatedTarget;
    const row = event.currentTarget as HTMLElement;
    if (!(next instanceof Node && row.contains(next)) && this.editing() === key) {
      this.editing.set(undefined);
    }
  }

  /** What a row's fields are named after: the point's name, or its proposed ID. */
  nameOf(p: NewPoint): string {
    return String(p.base['name'] ?? p.base['id'] ?? '');
  }
}

/**
 * A point list to paste (point-list.ts), with Download template, and what each row gives: its
 * point, or the reason it is left out. Whoever shows it parses `text`, with the ids it refuses.
 */
@Component({
  selector: 'tdot-point-list-field',
  imports: [CoreModule],
  styles: ADDRESS_WRAPS,
  template: `
    <div class="d-flex a-i-center gap-8 m-b-8">
      <span class="text-muted">{{ 'Rows from a spreadsheet' | translate }}</span>
      <button type="button" class="btn btn-default btn-sm m-l-auto" (click)="downloadTemplate()"><i c8yIcon="download"></i> {{ 'Download template' | translate }}</button>
    </div>
    <c8y-form-group>
      <textarea class="form-control text-monospace" rows="6" [attr.aria-label]="'Point list' | translate" [value]="text()" (input)="text.set($any($event.target).value)"></textarea>
      <c8y-messages [helpMessage]="'Needs Point and Address. Optional: Type, Unit, Scale, In Cumulocity, Access.' | translate">
        @if (parsed().error; as e) {
          <c8y-message>{{ e }}</c8y-message>
        }
      </c8y-messages>
    </c8y-form-group>
    @if (parsed().rows.length) {
      <p class="m-b-8" role="status">
        {{ added() }} {{ (added() === 1 ? 'point' : 'points') | translate }}
        @if (parsed().rows.length - added(); as rows) {
          <span class="text-warning-dark">· {{ rows }} {{ (rows === 1 ? 'row left out' : 'rows left out') | translate }} </span>
        }
        @if (parsed().unused; as columns) {
          <span class="text-warning-dark">· {{ 'Not used' | translate }}: {{ columns.join(', ') }}</span>
        }
      </p>
      <table class="table table-condensed table-striped small">
        <thead>
          <tr>
            <th>{{ 'Line' | translate }}</th>
            <th>{{ 'Point' | translate }}</th>
            <th>{{ 'Address' | translate }}</th>
            <th>{{ 'In Cumulocity' | translate }}</th>
            <th>{{ 'Check' | translate }}</th>
          </tr>
        </thead>
        <tbody>
          @for (row of parsed().rows; track row.line) {
            <tr [class.text-danger]="!!row.reason">
              <td>{{ row.line }}</td>
              <td>
                {{ row.cells['point'] }}
                @if (row.point; as point) {
                  <small class="d-block text-muted">{{ sub(point) }}</small>
                }
              </td>
              <td class="text-monospace">
                {{ row.point ? address(row.point) : row.cells['address'] }}
                @if (row.point && row.pasted) {
                  <br /><span class="text-muted">{{ row.pasted }}</span>
                }
              </td>
              <td>{{ (row.point ? kinds(row.point) : '') | translate }}</td>
              <td>{{ row.reason ?? (row.warnings.join('; ') || ('OK' | translate)) }}</td>
            </tr>
          }
        </tbody>
      </table>
    }
  `,
})
export class PointListFieldComponent {
  readonly protocol = input.required<string>();
  readonly text = model('');
  readonly parsed = input.required<ParsedList>();

  readonly kinds = kindText;
  readonly sub = newPointSub;
  readonly address = (point: Config) => pointAddress(this.protocol(), point);
  readonly added = computed(() => this.parsed().rows.filter(r => r.point).length);

  downloadTemplate(): void {
    saveCsv(`${this.protocol()}-points.csv`, listTemplate(this.protocol()));
  }
}
