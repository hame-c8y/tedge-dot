import { Component, computed, effect, inject, input, output, untracked } from '@angular/core';
import { CoreModule } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';

import { SCHEMA, protocolInfo, setAt, type Config } from '../../generated/config-builder';
import { extraKeys } from '../../shared/form-model';
import { type PointContext, hintFor, pollInterval, samplingInterval } from '../../shared/in-force';
import type { LastValue } from '../../shared/last-values';
import { deprecatedMetaKeys, otherMetaKeys } from '../../shared/point-meta';
import { type PointView, durationText, readInterval, transmitOf } from '../../shared/point-views';
import { canSubscribe, readByOf, valuesPerDay, withReadBy } from '../../shared/transmit';
import { FORM_COLUMNS, FormFieldComponent, FormInputComponent, FormSectionComponent, FormShapeComponent, FormState, type InputOption } from '../form-parts';
import { PointCardsComponent } from './point-cards.component';
import { TransmitComponent } from './transmit.component';

const POINT = SCHEMA.$defs.point.properties;
/** The point keys the panel has fields for; others are listed under Also set. */
const PANEL_KEYS = [
  'id', 'datatype', 'unit', 'access', 'address', 'meta', 'subscribe', 'poll_interval', 'sampling_interval', 'report', 'grouping',
  'name', 'description', 'enabled', 'transform', 'map', 'mode', 'endianness', 'word_order', 'sample',
];
const READ_BY: InputOption[] = [
  { value: 'subscription', label: gettext('Subscription') },
  { value: 'cyclic', label: gettext('Cyclic read') },
];

/**
 * The panel of the open point, beside the table: On the device, In Cumulocity, Data reporting and
 * Advanced. A field writes when it changes. An inherited point is shown read-only, with Override,
 * which copies it into the device with the same id.
 *
 * The panel has its own FormState: for an own point it passes reads and edits to the form's; for an
 * inherited point it shows the library point at the place an override would take, and edits
 * nothing. Its folds keep their open state until the panel shows another point or closes.
 */
@Component({
  selector: 'tdot-point-panel',
  imports: [CoreModule, FormFieldComponent, FormInputComponent, FormSectionComponent, FormShapeComponent, PointCardsComponent, TransmitComponent],
  // The panel is narrow on any screen: two fields per row, such as the address fields.
  providers: [FormState, { provide: FORM_COLUMNS, useValue: 'col-xs-12 col-sm-6' }],
  host: { class: 'd-flex d-col', '(keydown.escape)': 'onEscape($event)' },
  template: `
    <!-- min-height 0 lets the card shrink to the panel's height, so its body scrolls. -->
    <div class="card m-b-0 d-flex d-col flex-grow" style="min-height: 0" role="region" tabindex="-1" [attr.aria-label]="view().id">
      <div class="card-header separator d-flex a-i-center gap-4">
        <div class="flex-grow min-width-0">
          <h4 class="card-title text-truncate" [title]="view().id">{{ view().id }}</h4>
          <small class="d-block text-muted text-truncate">{{ subtitle() }}</small>
        </div>
        <button type="button" class="btn btn-clean" [disabled]="!hasPrevious()" [attr.aria-label]="'Previous point' | translate" (click)="move.emit(-1)">
          <i c8yIcon="chevron-up"></i>
        </button>
        <button type="button" class="btn btn-clean" [disabled]="!hasNext()" [attr.aria-label]="'Next point' | translate" (click)="move.emit(1)">
          <i c8yIcon="chevron-down"></i>
        </button>
        <button type="button" class="btn btn-clean" [attr.aria-label]="'Close' | translate" (click)="closed.emit()">
          <i c8yIcon="times"></i>
        </button>
      </div>
      <div class="inner-scroll flex-grow">
        <div class="card-block">
          @if (view().inherited) {
            <div class="alert alert-info d-flex a-i-center" role="status">
              <span class="flex-grow"><i class="m-r-4" c8yIcon="book"></i>{{ 'From' | translate }} {{ view().library }}</span>
              <button type="button" class="btn btn-default btn-sm" (click)="override.emit()">{{ 'Override' | translate }}</button>
            </div>
          } @else if (view().overrides) {
            <p class="text-muted small"><i class="m-r-4" c8yIcon="book"></i>{{ 'Overrides the point of' | translate }} {{ view().library }}</p>
          }

          <p class="legend form-block">{{ 'On the device' | translate }}</p>
          <div class="row d-flex flex-wrap">
            <tdot-field [path]="base() + '/id'" [label]="'Point' | translate" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
            <tdot-field [path]="base() + '/datatype'" [label]="'Data type' | translate" kind="choice" [options]="datatypes" [readonly]="readonly()" [hint]="serverType()" columns="col-xs-12 col-sm-6" />
            <tdot-field [path]="base() + '/unit'" [label]="'Unit' | translate" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
            <tdot-field [path]="base() + '/access'" [label]="'Access' | translate" kind="choice" [options]="accesses" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
          </div>
          <div class="d-flex a-i-end">
            <div class="flex-grow">
              <tdot-shape [base]="base() + '/address'" [schema]="info().address" [readonly]="readonly()" />
            </div>
            @if (canBrowse() && !readonly()) {
              <button type="button" class="btn btn-default btn-sm m-b-16 m-l-8" (click)="browse.emit()">
                <i c8yIcon="sitemap"></i> {{ 'Browse' | translate }}
              </button>
            }
          </div>

          <p class="legend form-block">{{ 'In Cumulocity' | translate }}</p>
          <tdot-point-cards [base]="base()" [point]="view().point" [context]="context()" [protocol]="protocol()" [deviceType]="deviceType()" [readonly]="readonly()" />
          @if (lastValues().length) {
            <p class="small text-muted">
              {{ 'Last value' | translate }}:
              @for (v of lastValues(); track $index) {
                <span class="m-r-8">{{ v.text }} @if (v.time) {<span>({{ v.time | c8yDate: 'mediumTime' }})</span>}</span>
              }
            </p>
          }

          @if (!isMethod()) {
            <p class="legend form-block">{{ 'Data reporting' | translate }}</p>
            <div class="row d-flex flex-wrap">
              @if (readBy() === 'received') {
                <div class="col-xs-12 col-sm-6">
                  <p class="small text-medium m-b-4">{{ 'Read by' | translate }}</p>
                  <p>{{ 'Received' | translate }}</p>
                </div>
              } @else {
                <tdot-input
                  [label]="'Read by' | translate"
                  kind="choice"
                  [options]="subscribable() ? readByOptions : cyclicOnly"
                  [value]="readBy()"
                  [readonly]="readonly() || !subscribable()"
                  columns="col-xs-12 col-sm-6"
                  (valueChange)="setReadBy($any($event))"
                />
                @if (readBy() === 'subscription') {
                  <tdot-field [path]="base() + '/sampling_interval'" [label]="'Sampling interval' | translate" [placeholder]="inherited().sampling" [hint]="inherited().samplingHint" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
                } @else {
                  <tdot-field [path]="base() + '/poll_interval'" [label]="'Cyclic read rate' | translate" [placeholder]="inherited().poll" [hint]="inherited().pollHint" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
                }
              }
              <tdot-transmit [base]="base()" [context]="context()" [grouped]="grouped()" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
            </div>
            @if (perDay(); as n) {
              <p class="small text-muted">{{ 'About' | translate }} {{ n | number: '1.0-0' }} {{ 'values a day' | translate }}</p>
            }
          }

          <tdot-section [key]="base() + '/advanced'" title="Advanced" [detail]="advancedOpen() ? '' : 'Name, scaling, value map'" [defaultOpen]="advancedOpen()">
            <div class="row d-flex flex-wrap">
              <tdot-field [path]="base() + '/name'" [label]="'Name' | translate" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
              <tdot-field [path]="base() + '/enabled'" [label]="'Enabled' | translate" kind="toggle" [fallback]="true" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
              <tdot-field [path]="base() + '/description'" [label]="'Description' | translate" [readonly]="readonly()" columns="col-xs-12" />
              <tdot-field [path]="base() + '/transform/multiplier'" [label]="'Multiplier' | translate" kind="number" [placeholder]="'1'" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
              <tdot-field [path]="base() + '/transform/offset'" [label]="'Offset' | translate" kind="number" [placeholder]="'0'" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
              @if (protocol() === 'modbus') {
                <tdot-field [path]="base() + '/endianness'" [label]="'Byte order' | translate" kind="choice" [options]="byteOrders" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
                <tdot-field [path]="base() + '/word_order'" [label]="'Word order' | translate" kind="choice" [options]="byteOrders" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
              }
              @if (grouped()) {
                <tdot-field [path]="base() + '/sample'" [label]="'Publish samples' | translate" kind="toggle" [readonly]="readonly()" columns="col-xs-12 col-sm-6" />
              }
            </div>
            @if (view().point['map'] !== undefined) {
              <p class="small">{{ 'A value map is set. Edit it in the TOML view.' | translate }}</p>
            }
            @if (alsoSet().length) {
              <p class="text-muted small">
                {{ 'Also set, kept as is:' | translate }}
                @for (k of alsoSet(); track k.key) {
                  <code class="m-r-4" [title]="k.deprecated ? ('Deprecated' | translate) : ''">{{ k.key }}@if (k.deprecated) { ({{ 'deprecated' | translate }})}</code>
                }
              </p>
            }
          </tdot-section>
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      /* Beside the table it stays in view while the table scrolls, its body scrolling; in the
         table's place, on a compact form, it is as tall as its content. */
      :host(.tdot-panel-beside) {
        position: sticky;
        top: 0;
        max-height: var(--tdot-editor-height, 75vh);
      }
      /* Below md the page scrolls: opening a point leaves room for the shell's header. */
      @media (max-width: 991px) {
        :host(:not(.tdot-panel-beside)) {
          scroll-margin-top: var(--c8y-navbar-height, 48px);
        }
      }
    `,
  ],
})
export class PointPanelComponent {
  private readonly form = inject(FormState, { skipSelf: true });
  readonly state = inject(FormState);

  readonly view = input.required<PointView>();
  readonly context = input.required<PointContext>();
  /** The device's index, or undefined in a point library. */
  readonly device = input<number>();
  readonly deviceName = input('');
  readonly deviceType = input<string>();
  readonly protocol = input('');
  readonly grouped = input(false);
  readonly hasPrevious = input(false);
  readonly hasNext = input(false);
  readonly lastValues = input<readonly LastValue[]>([]);
  /** The data type the server reports for the point's node, after Browse. */
  readonly serverType = input<string>();

  readonly closed = output<void>();
  readonly move = output<-1 | 1>();
  readonly override = output<void>();
  readonly browse = output<void>();

  readonly datatypes = POINT.datatype.enum as string[];
  readonly accesses = POINT.access.enum as string[];
  readonly byteOrders = POINT.endianness.enum as string[];
  readonly readByOptions = READ_BY;
  readonly cyclicOnly = READ_BY.slice(1);

  readonly readonly = computed(() => this.view().inherited);
  readonly info = computed(() => protocolInfo(this.protocol()));
  readonly canBrowse = computed(() => this.protocol() === 'opcua');
  readonly isMethod = computed(() => this.view().point['access'] === 'call_method');
  readonly subtitle = computed(() => [this.deviceName(), this.view().address].filter(Boolean).join(' · '));
  /** Where the panel's fields read: the own point's path, or where an override would go. */
  readonly scope = computed<{ config: Config; base: string }>(() => {
    const view = this.view();
    const config = this.form.config();
    if (!view.inherited && view.path) {
      return { config, base: view.path };
    }
    const d = this.device() ?? 0;
    const points: Config[] = config['device']?.[d]?.point ?? [];
    const base = `/device/${d}/point/${points.length}`;
    return { config: setAt(config, base, view.point), base };
  });
  readonly base = computed(() => this.scope().base);
  readonly readBy = computed(() => readByOf(this.protocol(), this.view().point));
  readonly subscribable = computed(() => canSubscribe(this.protocol(), this.view().point));
  /** The intervals a point gets when its own fields are empty. */
  readonly inherited = computed(() => {
    const parent = { ...this.context(), point: {} };
    const poll = pollInterval(parent);
    const sampling = samplingInterval(parent);
    return {
      poll: durationText(poll.value),
      pollHint: this.state.value(`${this.base()}/poll_interval`) === undefined ? hintFor(poll, durationText) : undefined,
      sampling: durationText(sampling.value),
      samplingHint: this.state.value(`${this.base()}/sampling_interval`) === undefined ? hintFor(sampling, durationText) : undefined,
    };
  });
  readonly perDay = computed(() => {
    const ctx = this.context();
    return valuesPerDay(readInterval(this.protocol(), ctx, this.view().point)?.value, transmitOf(ctx));
  });
  readonly alsoSet = computed(() => {
    const point = this.view().point;
    return [
      ...extraKeys(point, PANEL_KEYS).map(key => ({ key, deprecated: false })),
      ...deprecatedMetaKeys(point).map(key => ({ key: `meta.${key}`, deprecated: true })),
      ...otherMetaKeys(point).map(key => ({ key: `meta.${key}`, deprecated: false })),
    ];
  });
  private readonly advancedPaths = computed(() =>
    ['name', 'enabled', 'description', 'transform', 'endianness', 'word_order', 'sample', 'map'].map(k => `${this.base()}/${k}`)
  );
  readonly advancedOpen = computed(() => this.advancedPaths().some(p => this.state.value(p) !== undefined) || this.state.hasErrorAt(this.advancedPaths()));

  constructor() {
    this.state.bind({
      config: () => this.scope().config,
      problems: () => (this.view().inherited ? [] : [...this.form.errors()].map(([path, message]) => ({ path, message, label: '' }))),
      apply: next => {
        if (!this.readonly()) {
          this.form.edit(() => next);
        }
      },
    });
    // Another point: its folds start from their defaults.
    effect(() => {
      this.view().key;
      untracked(() => this.state.resetOpen(''));
    });
  }

  setReadBy(value: 'subscription' | 'cyclic' | undefined): void {
    if (value) {
      this.state.set(this.base(), withReadBy(this.state.value(this.base()) ?? {}, value));
    }
  }

  /** Escape in a field closes the panel too; the table handles it elsewhere. */
  onEscape(event: Event): void {
    if (!(event.target as HTMLElement).closest('select')) {
      event.preventDefault();
      this.closed.emit();
    }
  }
}
