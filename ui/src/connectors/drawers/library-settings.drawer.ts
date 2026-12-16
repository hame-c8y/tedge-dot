import { Component, computed } from '@angular/core';
import { CoreModule, Status } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';

import type { Config } from '../../generated/config-builder';
import { extraKeys, withProtocol } from '../../shared/form-model';
import { FORM_COLUMNS, FormFieldComponent, FormInputComponent, FormState, type InputOption, PROTOCOL_OPTIONS } from '../form-parts';
import { DRAWER_COLUMNS, DrawerFrameComponent, DrawerSectionComponent } from './drawer-parts';
import { SettingsDrawer } from './editor-drawer';

const KNOWN_LIBRARY_KEYS = ['protocol', 'type', 'description', 'version', 'namespaces'];

/** Library settings: a point library's `[library]` table, on a copy that Apply writes as one edit. */
@Component({
  selector: 'tdot-library-settings',
  imports: [CoreModule, DrawerFrameComponent, DrawerSectionComponent, FormFieldComponent, FormInputComponent],
  providers: [FormState, { provide: FORM_COLUMNS, useValue: DRAWER_COLUMNS }],
  host: { style: 'display: contents' },
  template: `
    <tdot-drawer-frame [title]="'Library settings'" [subtitle]="fileName" (cancel)="cancel()" (apply)="apply()">
      <tdot-drawer-section [title]="'Library'">
        <tdot-input
          [label]="'Protocol' | translate"
          kind="choice"
          [options]="protocols()"
          [value]="protocol()"
          [placeholder]="protocol() ? undefined : ('Choose a protocol' | translate)"
          [needed]="true"
          [readonly]="protocolFixed && !lacksProtocol"
          [hint]="lacksProtocol ? undefined : ((protocolFixed ? 'Fixed once saved' : 'Changes every point') | translate)"
          [error]="protocol() ? state.error('/library/protocol') : ('Required' | translate)"
          [columns]="columns"
          (valueChange)="switchTo($any($event))"
        />
        <tdot-field path="/library/type" [label]="'Device type' | translate" [hint]="'For devices that set none' | translate" />
        <tdot-field path="/library/version" [label]="'Version' | translate" />
        <tdot-field path="/library/description" [label]="'Description' | translate" columns="col-xs-12" />
        @if (protocol() === 'opcua' || state.value('/library/namespaces') !== undefined) {
          <tdot-field path="/library/namespaces" [label]="'Namespaces' | translate" kind="list" columns="col-xs-12" [hint]="'In index order' | translate" />
        }
        @if (otherKeys().length) {
          <p class="col-xs-12 text-muted small">{{ 'Also set, kept as is:' | translate }} @for (k of otherKeys(); track k) {<code class="m-r-4">{{ k }}</code>}</p>
        }
      </tdot-drawer-section>
    </tdot-drawer-frame>
  `,
})
export class LibrarySettingsDrawerComponent extends SettingsDrawer {
  fileName = '';
  /** Once saved, the library's type and folder name its protocol. */
  protocolFixed = false;

  readonly columns = DRAWER_COLUMNS;
  /** Every protocol, or the one a saved library's type names, when its file has none. */
  readonly protocols = computed<readonly InputOption[]>(() => {
    const fixed = this.lacksProtocol ? this.checkOptions?.protocol : undefined;
    return fixed ? [PROTOCOL_OPTIONS.find(o => o.value === fixed) ?? { value: fixed, label: fixed }] : PROTOCOL_OPTIONS;
  });
  readonly protocol = this.state.protocol;
  readonly otherKeys = computed(() => extraKeys((this.copy()['library'] ?? {}) as Config, KNOWN_LIBRARY_KEYS));

  async switchTo(protocol: string | undefined): Promise<void> {
    if (!protocol || protocol === this.protocol()) {
      return;
    }
    const points = Array.isArray(this.copy()['point']) ? this.copy()['point'].length : 0;
    const ok =
      this.lacksProtocol ||
      points === 0 ||
      (await this.modal
        .confirm(gettext('Switch the protocol?'), gettext('Points get new addresses. A default ID such as temperature changes with it; IDs you chose stay.'), Status.WARNING, {
          ok: gettext('Switch'),
          cancel: gettext('Cancel'),
        })
        .catch(() => false));
    if (ok) {
      this.copy.set(withProtocol('library', this.config, this.copy(), protocol));
    }
  }
}
