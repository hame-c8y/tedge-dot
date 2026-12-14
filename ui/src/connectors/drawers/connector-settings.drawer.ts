import { Component, computed } from '@angular/core';
import { CoreModule, Status } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';

import { PROTOCOL_IDS, SCHEMA, protocolInfo, type Config } from '../../generated/config-builder';
import { OUTPUTS, POLICIES } from '../../generated/form-options';
import { switchProtocol } from '../../shared/form-model';
import { pairOf, securityPairs, withPair } from '../../shared/opcua-security';
import { FORM_COLUMNS, FormFieldComponent, FormInputComponent, FormShapeComponent, FormState, type InputOption } from '../form-parts';
import { TransmitComponent } from '../points/transmit.component';
import { DRAWER_COLUMNS, DrawerFrameComponent, DrawerSectionComponent } from './drawer-parts';
import { SettingsDrawer } from './editor-drawer';

const CONNECTOR = SCHEMA.properties.connector.properties;
const DEPRECATED_OUTPUT: Record<string, string> = { samples: 'single', measurements: 'group' };
/** The `[connection]` keys of OPC UA that the security choice writes. */
const SECURITY_KEYS = ['security_policy', 'security_mode'];

/**
 * Connector settings: what applies to the whole file, on a copy that Apply writes as one edit
 * (design.md "Drawers"). The protocol switch asks first, as it changes every device and point.
 */
@Component({
  selector: 'tdot-connector-settings',
  imports: [
    CoreModule,
    DrawerFrameComponent,
    DrawerSectionComponent,
    FormFieldComponent,
    FormInputComponent,
    FormShapeComponent,
    TransmitComponent,
  ],
  providers: [FormState, { provide: FORM_COLUMNS, useValue: DRAWER_COLUMNS }],
  host: { style: 'display: contents' },
  template: `
    <tdot-drawer-frame [title]="'Connector settings'" [subtitle]="fileName" (cancel)="cancel()" (apply)="apply()">
      <tdot-drawer-section [title]="'Service'">
        <tdot-input
          [label]="'Protocol' | translate"
          kind="choice"
          [options]="protocols"
          [value]="protocol()"
          [hint]="'Changes every device and point' | translate"
          [columns]="columns"
          (valueChange)="switchTo($any($event))"
        />
        <tdot-field path="/connector/service_name" [label]="'Service name' | translate" [hint]="serviceHint()" [placeholder]="'tedge-dot-' + protocol()" />
        <tdot-field path="/connector/log_level" [label]="'Log level' | translate" kind="choice" [options]="logLevels" />
      </tdot-drawer-section>

      <tdot-drawer-section [title]="'Data reporting'" [description]="'Defaults for all devices and points'">
        <tdot-field path="/connector/poll_interval" [label]="'Cyclic read rate' | translate" [placeholder]="'2 s'" />
        @if (protocol() === 'opcua') {
          <tdot-field path="/connector/sampling_interval" [label]="'Sampling interval' | translate" [placeholder]="'As the rate' | translate" />
        }
        <tdot-transmit base="/connector" [grouped]="grouped()" [columns]="columns" />
        @if (grouped()) {
          <tdot-field path="/connector/grouping/by" [label]="'Group by' | translate" kind="choice" [options]="policies" />
          @if (state.value('/connector/grouping/by') === 'frame') {
            <tdot-field path="/connector/grouping/window" [label]="'Window' | translate" example="500ms" />
          }
        }
      </tdot-drawer-section>

      @if (hasConnection()) {
        <tdot-drawer-section [title]="connectionTitle()" [description]="'Shared by all devices in this file'">
          @if (protocol() === 'opcua') {
            <tdot-input
              [label]="'Default security' | translate"
              kind="choice"
              [options]="pairs"
              [value]="pair()"
              [placeholder]="'None' | translate"
              [columns]="columns"
              (valueChange)="setPair($any($event))"
            />
          }
          <tdot-shape base="/connection" [schema]="info().connection" [skip]="protocol() === 'opcua' ? securityKeys : []" />
        </tdot-drawer-section>
      }

      <tdot-drawer-section
        [title]="'Advanced'"
        fold="/connector/advanced"
        [defaultOpen]="advancedOpen()"
        [description]="advancedOpen() ? 'Open because a value is set' : ''"
        [summary]="'Output, requests in flight, MQTT broker, timeouts'"
      >
        <tdot-field path="/connector/output" [label]="'Output' | translate" kind="choice" [options]="outputs()" />
        <tdot-field path="/connector/max_inflight" [label]="'Requests in flight per device' | translate" kind="integer" [placeholder]="'4'" />
        <tdot-field path="/connector/max_inflight_total" [label]="'Requests in flight in total' | translate" kind="integer" [placeholder]="'32'" />
        <tdot-field path="/mqtt/host" [label]="'MQTT host' | translate" [placeholder]="'127.0.0.1'" />
        <tdot-field path="/mqtt/port" [label]="'MQTT port' | translate" kind="integer" [placeholder]="'1883'" />
        <tdot-field path="/connector/point_library_path" [label]="'Point library path' | translate" [placeholder]="'Default' | translate" />
        <tdot-field path="/connector/operation_timeout" [label]="'Operation timeout' | translate" />
        <tdot-field path="/connector/stall_timeout" [label]="'Stall timeout' | translate" />
        @if (grouped()) {
          <tdot-field path="/connector/measurement/type" [label]="'Measurement type' | translate" [placeholder]="protocol()" />
          <tdot-field path="/connector/measurement/fragment" [label]="'Measurement fragment' | translate" [hint]="'Empty: the type' | translate" />
          <tdot-field path="/connector/measurement/point_separator" [label]="'Point separator' | translate" [hint]="'Empty: off' | translate" />
        }
        @if (deprecatedOutput(); as replacement) {
          <div class="col-xs-12">
            <div class="alert alert-warning" role="status">
              output = "{{ state.value('/connector/output') }}" {{ 'is deprecated.' | translate }}
              <button type="button" class="btn btn-default btn-sm m-l-8" (click)="state.set('/connector/output', replacement)">
                {{ 'Use' | translate }} "{{ replacement }}"
              </button>
            </div>
          </div>
        }
      </tdot-drawer-section>
    </tdot-drawer-frame>
  `,
})
export class ConnectorSettingsDrawerComponent extends SettingsDrawer {
  /** The file's name without `.toml`, for From the file name. */
  fileName = '';

  readonly columns = DRAWER_COLUMNS;
  readonly protocols: InputOption[] = PROTOCOL_IDS.map(id => {
    const info = protocolInfo(id);
    return { value: id, label: `${info.label}${info.preview ? ' (preview)' : ''}` };
  });
  readonly logLevels = CONNECTOR.log_level.enum as string[];
  readonly policies = POLICIES.map(p => p.id);
  readonly securityKeys = SECURITY_KEYS;
  readonly pairs: InputOption[] = securityPairs().map(p => ({ value: p.value, label: p.deprecated ? `${p.label} (deprecated)` : p.label }));

  readonly protocol = this.state.protocol;
  readonly info = computed(() => protocolInfo(this.protocol()));
  readonly connector = computed<Config>(() => this.copy()['connector'] ?? {});
  readonly grouped = computed(() => ['group', 'measurements'].includes(this.connector()['output']));
  readonly deprecatedOutput = computed(() => DEPRECATED_OUTPUT[this.connector()['output']]);
  readonly outputs = computed(() => (this.deprecatedOutput() ? [...OUTPUTS, this.connector()['output']] : OUTPUTS));
  readonly hasConnection = computed(() => Object.keys(this.info()?.connection?.properties ?? {}).length > 0 || this.copy()['connection'] !== undefined);
  readonly connectionTitle = computed(() => (this.protocol() === 'opcua' ? 'OPC UA client' : 'Connection'));
  readonly pair = computed(() => pairOf(this.copy()['connection'])?.value);
  readonly serviceHint = computed(() =>
    this.fileName && this.connector()['service_name'] === `tedge-dot-${this.fileName}` ? 'From the file name' : undefined
  );
  private readonly advancedPaths = [
    '/connector/output',
    '/connector/max_inflight',
    '/connector/max_inflight_total',
    '/mqtt',
    '/connector/point_library_path',
    '/connector/operation_timeout',
    '/connector/stall_timeout',
    '/connector/measurement',
  ];
  /** Advanced opens when a value inside is set or has a problem (design.md "Values in force"). */
  readonly advancedOpen = computed(
    () => this.advancedPaths.some(p => this.state.value(p) !== undefined && !(p === '/mqtt' && this.isDefaultMqtt())) || this.state.hasErrorAt(this.advancedPaths)
  );

  /** A new file's `[mqtt]` with the defaults doesn't open Advanced. */
  private isDefaultMqtt(): boolean {
    const mqtt = this.state.value('/mqtt') ?? {};
    return Object.keys(mqtt).every(k => (k === 'host' && mqtt.host === '127.0.0.1') || (k === 'port' && mqtt.port === 1883));
  }

  async switchTo(protocol: string | undefined): Promise<void> {
    if (!protocol || protocol === this.protocol()) {
      return;
    }
    const ok = await this.modal
      .confirm(
        gettext('Switch the protocol?'),
        gettext('Devices and points get new addresses. Default names such as opc1 change with it; names you chose stay.'),
        Status.WARNING,
        { ok: gettext('Switch'), cancel: gettext('Cancel') }
      )
      .catch(() => false);
    if (ok) {
      this.copy.set(switchProtocol(this.copy(), protocol));
    } else {
      // The list shows the protocol the copy still has.
      this.copy.set({ ...this.copy() });
    }
  }

  setPair(value: string | undefined): void {
    const pair = securityPairs().find(p => p.value === value);
    this.state.set('/connection', withPair(this.copy()['connection'] ?? {}, pair));
  }
}
