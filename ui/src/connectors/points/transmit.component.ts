import { Component, computed, inject, input } from '@angular/core';
import { CoreModule } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';

import { groupingOf } from '../../generated/batch';
import { getAt, type Config } from '../../generated/config-builder';
import { type InForce, type PointContext, groupingInForce, reportInForce, inheritedPolicies } from '../../shared/in-force';
import { durationText } from '../../shared/point-views';
import { type Transmit, type TransmitMode, isDurationPath, tidyDuration, transmitInForce, withTransmit } from '../../shared/transmit';
import { FormInputComponent, FormState, type InputOption } from '../form-parts';

const MODES: (InputOption & { value: TransmitMode })[] = [
  { value: 'every', label: gettext('Every reading') },
  { value: 'change', label: gettext('On change') },
  { value: 'interval', label: gettext('Every interval') },
];
const AGGREGATE_NAMES = ['mean', 'min', 'max', 'last'];

/**
 * Transmit: what a table's readings send, for a point, a device or the connector. The fields show
 * the table's own keys, with what it inherits as placeholders; a change writes the table's
 * `report` and `grouping` with `withTransmit`, which keeps only what differs from the inherited
 * values. Every interval is for grouped output.
 */
@Component({
  selector: 'tdot-transmit',
  imports: [CoreModule, FormInputComponent],
  host: { style: 'display: contents' },
  template: `
    <tdot-input
      [label]="'Transmit' | translate"
      kind="choice"
      [options]="modes()"
      [value]="current().mode"
      [readonly]="readonly()"
      [hint]="modeHint()"
      [columns]="columns()"
      (valueChange)="setMode($any($event))"
    />
    @switch (current().mode) {
      @case ('change') {
        <tdot-input [label]="'Deadband' | translate" kind="number" [value]="own('report', 'deadband')" [placeholder]="parentText('deadband')" [error]="error('report/deadband')" [readonly]="readonly()" [columns]="columns()" (valueChange)="set('deadband', $event)" />
        <tdot-input [label]="'At most every' | translate" [value]="own('report', 'min_interval')" [placeholder]="parentText('min_interval')" [error]="error('report/min_interval')" [readonly]="readonly()" [columns]="columns()" (valueChange)="set('min_interval', $event)" />
        <tdot-input [label]="'Debounce' | translate" [value]="own('report', 'debounce')" [placeholder]="parentText('debounce')" [error]="error('report/debounce')" [readonly]="readonly()" [columns]="columns()" (valueChange)="set('debounce', $event)" />
        <tdot-input [label]="'Heartbeat' | translate" [value]="own('report', 'max_interval')" [placeholder]="parentText('max_interval')" [error]="error('report/max_interval')" [readonly]="readonly()" [columns]="columns()" (valueChange)="set('max_interval', $event)" />
      }
      @case ('interval') {
        <tdot-input [label]="'Every' | translate" [value]="own('grouping', 'every')" [placeholder]="parentText('every')" [error]="error('grouping/every')" [readonly]="readonly()" [columns]="columns()" (valueChange)="set('every', $event)" />
        <fieldset [class]="columns()">
          <legend class="small text-medium m-b-4">{{ 'Aggregates' | translate }}</legend>
          <div class="d-flex flex-wrap gap-8">
            @for (name of aggregateNames; track name) {
              <label class="c8y-checkbox">
                <input type="checkbox" [checked]="aggregates().includes(name)" [disabled]="readonly()" (change)="toggleAggregate(name, $any($event.target).checked)" />
                <span></span>
                <span>{{ name }}</span>
              </label>
            }
          </div>
        </fieldset>
      }
    }
  `,
})
export class TransmitComponent {
  readonly state = inject(FormState);
  /** The path of the table: `/connector`, `/device/0` or a point. */
  readonly base = input.required<string>();
  /** The point's context; without it, the table is the connector's or a device's. */
  readonly context = input<PointContext>();
  /** For a device's table: its index. */
  readonly device = input<number>();
  readonly grouped = input(false);
  readonly readonly = input(false);
  readonly columns = input('col-xs-12 col-sm-6 col-md-3');

  readonly aggregateNames = AGGREGATE_NAMES;
  readonly table = computed<Config>(() => this.state.value(this.base()) ?? {});
  /** The values in force with the table's own keys, and without them. */
  private readonly levels = computed(() => {
    const config = this.state.config();
    const ctx = this.context();
    const full: PointContext = ctx ?? { config, device: this.device(), point: {} };
    const parent: PointContext = ctx
      ? { ...ctx, point: {} }
      : this.device() !== undefined
        ? { config, point: {} }
        : { config: { ...config, connector: { ...(config['connector'] ?? {}), report: undefined, grouping: undefined, batch: undefined } }, point: {} };
    return {
      current: transmitInForce(reportInForce(full), groupingInForce(full)),
      parentReport: reportInForce(parent),
      parentGrouping: groupingInForce(parent),
    };
  });
  readonly current = computed<Transmit>(() => this.levels().current);
  readonly parent = computed<Transmit>(() => transmitInForce(this.levels().parentReport, this.levels().parentGrouping));
  readonly modes = computed(() => MODES.filter(m => m.value !== 'interval' || this.grouped() || this.current().mode === 'interval'));
  readonly aggregates = computed(() => this.current().aggregates ?? []);
  readonly modeHint = computed(() => {
    const mode = this.parent().mode;
    return this.current().mode === mode ? undefined : `Default: ${MODES.find(m => m.value === mode)?.label.toLowerCase()}`;
  });

  own(table: 'report' | 'grouping', key: string): unknown {
    // The older key `batch` holds a grouping too; withTransmit writes it as `grouping`.
    return table === 'grouping' ? groupingOf(this.table())?.[key] : getAt(this.table(), `/${table}/${key}`);
  }

  error(path: string): string | undefined {
    return this.state.error(`${this.base()}/${path}`) ?? this.state.error(`${this.base()}/${path.replace('grouping/', 'batch/')}`);
  }

  parentText(key: keyof Transmit): string {
    const value = this.parent()[key];
    return value === undefined ? '' : typeof value === 'number' ? String(value) : durationText(value);
  }

  setMode(mode: TransmitMode | undefined): void {
    if (mode) {
      this.write({ ...this.current(), mode });
    }
  }

  set(key: keyof Transmit, value: unknown): void {
    const own = typeof value === 'string' && isDurationPath(key) ? tidyDuration(value) : value;
    this.write({ ...this.current(), [key]: own ?? this.parent()[key] });
  }

  toggleAggregate(name: string, on: boolean): void {
    const names = new Set(this.aggregates());
    if (on) {
      names.add(name);
    } else {
      names.delete(name);
    }
    this.write({ ...this.current(), aggregates: AGGREGATE_NAMES.filter(n => names.has(n)) });
  }

  /** A point passes its library point too, whose grouping merges with the point's first. */
  private write(next: Transmit): void {
    const ctx = this.context();
    const inherited = ctx
      ? inheritedPolicies(ctx)
      : { report: valuesOf(this.levels().parentReport), grouping: valuesOf(this.levels().parentGrouping) };
    this.state.set(this.base(), withTransmit(this.table(), next, inherited));
  }
}

function valuesOf(inForce: Record<string, InForce>): Config {
  return Object.fromEntries(Object.entries(inForce).filter(([, v]) => v.value !== undefined).map(([k, v]) => [k, v.value]));
}
