import { Component, computed, inject, input } from '@angular/core';
import { CoreModule } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';

import type { Config } from '../../generated/config-builder';
import type { NewKinds } from '../../shared/file-changes';
import { type PointContext, hintFor, measurementNamesInForce } from '../../shared/in-force';
import {
  ALARM_SEVERITIES,
  type AlarmSpec,
  type Condition,
  type EventSpec,
  alarmDefaults,
  alarmsOf,
  eventDefaults,
  eventsOf,
  kindsOf,
  measurementCard,
  parameterCard,
  parameterSets,
  withAlarms,
  withEvents,
  withMeasurement,
  withParameter,
} from '../../shared/point-meta';
import { FormInputComponent, FormState, type InputOption } from '../form-parts';
import { KINDS } from './points-table.component';

type Op = Condition['op'];
const CARD_COLUMNS = 'col-xs-12 col-sm-6';
const ALARM_WHEN: InputOption[] = [
  { value: 'true', label: gettext('While true') },
  { value: 'above', label: gettext('Above') },
  { value: 'below', label: gettext('Below') },
  { value: 'equals', label: gettext('Equals') },
  { value: 'not_equals', label: gettext('Not equals') },
];
const EVENT_WHEN: InputOption[] = [{ value: 'change', label: gettext('On change') }, ...ALARM_WHEN.slice(1)];

/** A condition with another operator, keeping the value where the operators share one. */
export function withOp(when: Condition | undefined, op: Op): Condition {
  if (op === 'true') {
    return { op };
  }
  if (op === 'above' || op === 'below') {
    const value = when && 'value' in when ? when.value : when && 'values' in when && typeof when.values[0] === 'number' ? when.values[0] : 0;
    return { op, value, ...(when && 'hysteresis' in when && when.hysteresis !== undefined ? { hysteresis: when.hysteresis } : {}) };
  }
  const values = when && 'values' in when ? when.values : when && 'value' in when ? [when.value] : [];
  return { op, values };
}

/** Values typed as a list: numbers and booleans as such, the rest as text. */
export function parseValues(text: string): (string | number | boolean)[] {
  return text
    .split(',')
    .map(v => v.trim())
    .filter(Boolean)
    .map(v => (v === 'true' ? true : v === 'false' ? false : Number.isFinite(Number(v)) ? Number(v) : v));
}

/**
 * In Cumulocity: the cards of what a point becomes, read from and written to its `meta` with
 * point-meta.ts (design.md "What a point becomes in Cumulocity"). Empty fields keep the flows'
 * defaults, shown as placeholders. A method shows only its card.
 */
@Component({
  selector: 'tdot-point-cards',
  imports: [CoreModule, FormInputComponent],
  template: `
    @if (isMethod()) {
      <div class="card m-b-8" [class.tdot-new]="added()?.kinds?.has('method')"><div class="card-block p-8">
        <i class="m-r-4" [c8yIcon]="kinds.method.icon"></i><strong>{{ 'Method' | translate }}</strong>
        @if (added()?.kinds?.has('method')) {
          <span class="tag tag--warning m-l-8">{{ 'New' | translate }}</span>
        }
        <span class="text-muted m-l-8">{{ 'Called from Cumulocity' | translate }}</span>
      </div></div>
    } @else {
      <div class="row d-flex flex-wrap">
        <!-- Measurement -->
        <div [class]="measurement().on ? 'col-xs-12' : cardColumns">
          <div class="card m-b-8" [class.tdot-new]="added()?.kinds?.has('measurement')"><div class="card-block p-8">
            <div class="d-flex a-i-center gap-8">
              <label class="c8y-switch" [title]="measurement().available ? '' : ('Not a number or a boolean' | translate)">
                <input type="checkbox" [checked]="measurement().on" [disabled]="readonly() || !measurement().available" (change)="setMeasurement({ on: $any($event.target).checked })" />
                <span></span>
                <span><i class="m-r-4" [c8yIcon]="kinds.measurement.icon"></i>{{ 'Measurement' | translate }}</span>
              </label>
              @if (added()?.kinds?.has('measurement')) {
                <span class="tag tag--warning">{{ 'New' | translate }}</span>
              }
            </div>
            @if (measurement().on && measurement().implicit) {
              <p class="text-muted small m-t-4 m-b-0">{{ 'On by default' | translate }}</p>
            }
            @if (measurement().on) {
              <div class="row d-flex flex-wrap m-t-8">
                <tdot-input [label]="'Type' | translate" [value]="measurement().type" [placeholder]="names().type.value" [hint]="nameHint('type')" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setMeasurement({ type: $any($event) })" />
                <tdot-input [label]="'Fragment' | translate" [value]="measurement().fragment ?? measurement().group" [placeholder]="names().fragment.value" [hint]="nameHint('fragment')" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setMeasurement({ fragment: $any($event) })" />
                <tdot-input [label]="'Series' | translate" [value]="measurement().series" [placeholder]="names().series.value" [hint]="nameHint('series')" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setMeasurement({ series: $any($event) })" />
              </div>
              @if (measurement().group !== undefined) {
                <p class="text-warning-dark small m-b-0">{{ '"group" is deprecated: set the type and fragment.' | translate }}</p>
              }
            }
          </div></div>
        </div>

        <!-- Alarm -->
        <div [class]="alarms().length ? 'col-xs-12' : cardColumns">
          <div class="card m-b-8" [class.tdot-new]="isNew('alarm', alarms())"><div class="card-block p-8">
            <div class="d-flex a-i-center gap-8">
              <label class="c8y-switch">
                <input type="checkbox" [checked]="alarms().length > 0" [disabled]="readonly()" (change)="toggleAlarms($any($event.target).checked)" />
                <span></span>
                <span><i class="m-r-4" [c8yIcon]="kinds.alarm.icon"></i>{{ 'Alarm' | translate }}</span>
              </label>
              @if (isNew('alarm', alarms())) {
                <span class="tag tag--warning">{{ 'New' | translate }}</span>
              }
            </div>
            @for (a of alarms(); track $index; let i = $index) {
              <div class="row d-flex flex-wrap m-t-8" [class.separator-top]="i > 0">
                <tdot-input [label]="'When' | translate" kind="choice" [options]="alarmWhen" [value]="a.when.op" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setAlarm(i, { when: withOp(a.when, $any($event)) })" />
                @switch (a.when.op) {
                  @case ('true') {}
                  @case ('above') {
                    <ng-container *ngTemplateOutlet="threshold; context: { $implicit: a, i: i }" />
                  }
                  @case ('below') {
                    <ng-container *ngTemplateOutlet="threshold; context: { $implicit: a, i: i }" />
                  }
                  @default {
                    <tdot-input [label]="'Values' | translate" [value]="valuesText(a.when)" [hint]="'Comma-separated' | translate" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setAlarm(i, { when: { op: $any(a.when.op), values: parseValues($any($event) ?? '') } })" />
                  }
                }
                <tdot-input [label]="'Severity' | translate" kind="choice" [options]="severities" [value]="a.severity" [placeholder]="alarmDefault().severity" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setAlarm(i, { severity: $any($event) })" />
                <tdot-input [label]="'Text' | translate" [value]="a.text" [placeholder]="alarmDefault().text" [readonly]="readonly()" columns="col-xs-12 col-sm-8" (valueChange)="setAlarm(i, { text: $any($event) })" />
                <tdot-input [label]="'Type' | translate" [value]="a.type" [placeholder]="alarmDefault().type" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setAlarm(i, { type: $any($event) })" />
                @if (alarms().length > 1) {
                  <div class="col-xs-12">
                    @if (isNew('alarm', alarms(), a)) {
                      <span class="tag tag--warning m-r-8">{{ 'New' | translate }}</span>
                    }
                    @if (!readonly()) {
                      <button type="button" class="btn btn-link btn-xs text-danger p-l-0" (click)="removeAlarm(i)">{{ 'Remove alarm' | translate }}</button>
                    }
                  </div>
                }
              </div>
            }
            @if (alarms().length && !readonly()) {
              <button type="button" class="btn btn-link btn-xs p-l-0" (click)="addAlarm()"><i c8yIcon="plus-circle"></i> {{ 'Another alarm' | translate }}</button>
            }
          </div></div>
        </div>
        <ng-template #threshold let-a let-i="i">
          <tdot-input [label]="'Value' | translate" kind="number" [value]="a.when.value" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setAlarm(i, { when: { op: a.when.op, value: $any($event) ?? 0, hysteresis: a.when.hysteresis } })" />
          <tdot-input [label]="'Hysteresis' | translate" kind="number" [value]="a.when.hysteresis" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setAlarm(i, { when: { op: a.when.op, value: a.when.value, hysteresis: $any($event) } })" />
        </ng-template>

        <!-- Event -->
        <div [class]="events().length ? 'col-xs-12' : cardColumns">
          <div class="card m-b-8" [class.tdot-new]="isNew('event', events())"><div class="card-block p-8">
            <div class="d-flex a-i-center gap-8">
              <label class="c8y-switch">
                <input type="checkbox" [checked]="events().length > 0" [disabled]="readonly()" (change)="toggleEvents($any($event.target).checked)" />
                <span></span>
                <span><i class="m-r-4" [c8yIcon]="kinds.event.icon"></i>{{ 'Event' | translate }}</span>
              </label>
              @if (isNew('event', events())) {
                <span class="tag tag--warning">{{ 'New' | translate }}</span>
              }
            </div>
            @for (e of events(); track $index; let i = $index) {
              <div class="row d-flex flex-wrap m-t-8" [class.separator-top]="i > 0">
                <tdot-input [label]="'When' | translate" kind="choice" [options]="eventWhen" [value]="e.when?.op ?? 'change'" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setEventWhen(i, $any($event))" />
                @if (e.when; as when) {
                  @if (when.op === 'above' || when.op === 'below') {
                    <tdot-input [label]="'Value' | translate" kind="number" [value]="$any(when).value" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setEvent(i, { when: { op: $any(when.op), value: $any($event) ?? 0 } })" />
                  } @else if (when.op !== 'true') {
                    <tdot-input [label]="'Values' | translate" [value]="valuesText(when)" [hint]="'Comma-separated' | translate" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setEvent(i, { when: { op: $any(when.op), values: parseValues($any($event) ?? '') } })" />
                  }
                }
                <tdot-input [label]="'Text' | translate" [value]="e.text" [placeholder]="eventDefault().text" [readonly]="readonly()" columns="col-xs-12 col-sm-8" (valueChange)="setEvent(i, { text: $any($event) })" />
                <tdot-input [label]="'Type' | translate" [value]="e.type" [placeholder]="eventDefault().type" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setEvent(i, { type: $any($event) })" />
                <div [class]="fieldColumns">
                  <label class="c8y-checkbox m-t-24">
                    <input type="checkbox" [checked]="!!e.every" [disabled]="readonly()" (change)="setEvent(i, { every: $any($event.target).checked || undefined })" />
                    <span></span>
                    <span>{{ 'Every sample' | translate }}</span>
                  </label>
                </div>
                @if (events().length > 1 && isNew('event', events(), e)) {
                  <div class="col-xs-12">
                    <span class="tag tag--warning">{{ 'New' | translate }}</span>
                  </div>
                }
              </div>
            }
          </div></div>
        </div>

        <!-- Parameter -->
        <div [class]="parameter().on ? 'col-xs-12' : cardColumns">
          <div class="card m-b-8" [class.tdot-new]="added()?.kinds?.has('parameter')"><div class="card-block p-8">
            <div class="d-flex a-i-center gap-8">
              <label class="c8y-switch">
                <input type="checkbox" [checked]="parameter().on" [disabled]="readonly()" (change)="setParameter({ on: $any($event.target).checked })" />
                <span></span>
                <span><i class="m-r-4" [c8yIcon]="kinds.parameter.icon"></i>{{ 'Parameter' | translate }}</span>
              </label>
              @if (added()?.kinds?.has('parameter')) {
                <span class="tag tag--warning">{{ 'New' | translate }}</span>
              }
            </div>
            @if (parameter().on && parameter().implicit) {
              <p class="text-muted small m-t-4 m-b-0">{{ 'On because access is' | translate }} {{ point()['access'] }}</p>
            }
            @if (parameter().on) {
              <div class="row d-flex flex-wrap m-t-8">
                <tdot-input [label]="'Set' | translate" [value]="listText(parameter().set)" [placeholder]="sets()[0]" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setParameter({ set: $any($event) })" />
                <tdot-input [label]="'Group' | translate" [value]="listText(parameter().group)" [placeholder]="'control'" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setParameter({ group: $any($event) })" />
                <tdot-input [label]="'Key' | translate" [value]="parameter().key" [placeholder]="id()" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setParameter({ key: $any($event) })" />
                <tdot-input [label]="'Fragment' | translate" [value]="parameter().fragment" [hint]="'Instead of the set' | translate" [readonly]="readonly()" [columns]="fieldColumns" (valueChange)="setParameter({ fragment: $any($event) })" />
              </div>
            }
          </div></div>
        </div>
      </div>
    }
  `,
  // Not installed yet: the warning color of a changed row in the table.
  styles: [
    `
      .tdot-new {
        box-shadow: inset 3px 0 0 var(--c8y-palette-status-warning), 0 0 0 1px var(--c8y-palette-status-warning);
      }
    `,
  ],
})
export class PointCardsComponent {
  readonly state = inject(FormState);
  /** The point's path, as the drawer's state knows it. */
  readonly base = input.required<string>();
  /** The point as the device gets it, its library point merged in. */
  readonly point = input.required<Config>();
  readonly context = input.required<PointContext>();
  readonly protocol = input('');
  readonly deviceType = input<string>();
  readonly readonly = input(false);
  /** The kinds, alarms and events that are not installed yet: their cards say New. */
  readonly added = input<NewKinds>();

  readonly kinds = KINDS;
  readonly cardColumns = CARD_COLUMNS;
  readonly fieldColumns = 'col-xs-12 col-sm-4';
  readonly alarmWhen = ALARM_WHEN;
  readonly eventWhen = EVENT_WHEN;
  readonly severities: InputOption[] = ALARM_SEVERITIES.map(s => ({ value: s, label: s }));
  readonly withOp = withOp;
  readonly parseValues = parseValues;

  readonly id = computed(() => String(this.point()['id'] ?? ''));
  readonly isMethod = computed(() => this.point()['access'] === 'call_method' || (kindsOf(this.point()).length === 1 && kindsOf(this.point())[0] === 'method'));
  readonly measurement = computed(() => measurementCard(this.point()));
  readonly names = computed(() => measurementNamesInForce(this.context()));
  readonly alarms = computed<AlarmSpec[]>(() => alarmsOf(this.point()));
  readonly events = computed<EventSpec[]>(() => eventsOf(this.point()));
  readonly parameter = computed(() => parameterCard(this.point()));
  readonly sets = computed(() => parameterSets(this.point(), this.deviceType(), this.protocol()));
  readonly alarmDefault = computed(() => alarmDefaults(this.id()));
  readonly eventDefault = computed(() => eventDefaults(this.id()));

  /** The point's own table, which every card writes. */
  private own(): Config {
    return this.state.value(this.base()) ?? {};
  }

  private write(point: Config): void {
    this.state.set(this.base(), point);
  }

  /**
   * Whether the Alarm or Event card says New: its kind is not installed, or its only alarm or
   * event isn't. With `one`, one of several: that one isn't, while the card doesn't say it for all.
   */
  isNew(kind: 'alarm' | 'event', all: readonly (AlarmSpec | EventSpec)[], one?: AlarmSpec | EventSpec): boolean {
    const added = this.added();
    if (!added) {
      return false;
    }
    const types = kind === 'alarm' ? added.alarms : added.events;
    const card = added.kinds.has(kind) || (all.length === 1 && types.size > 0);
    return one ? !card && types.has(one.type ?? (kind === 'alarm' ? this.alarmDefault() : this.eventDefault()).type) : card;
  }

  nameHint(key: 'type' | 'fragment' | 'series'): string | undefined {
    const card = this.measurement();
    return card[key] === undefined ? hintFor(this.names()[key]) : undefined;
  }

  setMeasurement(change: { on?: boolean; type?: string; fragment?: string; series?: string }): void {
    const card = this.measurement();
    this.write(withMeasurement(this.own(), { on: card.on, type: card.type, fragment: card.fragment, series: card.series, group: card.group, ...change }));
  }

  toggleAlarms(on: boolean): void {
    this.write(withAlarms(this.own(), on ? [{ when: { op: 'true' } }] : []));
  }

  setAlarm(i: number, change: Partial<AlarmSpec>): void {
    this.write(withAlarms(this.own(), this.alarms().map((a, j) => (j === i ? { ...a, ...change } : a))));
  }

  addAlarm(): void {
    this.write(withAlarms(this.own(), [...this.alarms(), { when: { op: 'true' } }]));
  }

  removeAlarm(i: number): void {
    this.write(withAlarms(this.own(), this.alarms().filter((_, j) => j !== i)));
  }

  toggleEvents(on: boolean): void {
    this.write(withEvents(this.own(), on ? [{}] : []));
  }

  setEvent(i: number, change: Partial<EventSpec>): void {
    this.write(withEvents(this.own(), this.events().map((e, j) => (j === i ? { ...e, ...change } : e))));
  }

  setEventWhen(i: number, op: string | undefined): void {
    this.setEvent(i, { when: !op || op === 'change' ? undefined : withOp(this.events()[i].when, op as Op) });
  }

  setParameter(change: { on?: boolean; set?: string; group?: string; key?: string; fragment?: string }): void {
    const card = this.parameter();
    this.write(withParameter(this.own(), { on: card.on, set: card.set, group: card.group, key: card.key, fragment: card.fragment, ...change }));
  }

  valuesText(when: Condition): string {
    return 'values' in when ? when.values.join(', ') : '';
  }

  listText(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value.join(', ') : value;
  }
}
