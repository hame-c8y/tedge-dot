import { Component, inject, signal } from '@angular/core';
import { IManagedObject } from '@c8y/client';
import { CoreModule } from '@c8y/ngx-components';
import { SharedRepositoryModule } from '@c8y/ngx-components/repository/shared';
import { BsModalRef } from 'ngx-bootstrap/modal';

import { Latest, stillListed } from '../shared/choices';
import { ConnectorOperationsService, type MissingTypes } from '../shared/connector-operations.service';
import { errorText } from '../shared/errors';
import { type ManagedFile, fileOfType } from '../shared/naming';

type State = 'pick' | 'checked' | 'running' | 'done' | 'error';

/**
 * Sends a connector file or point library to every device in a group, as one bulk operation. A
 * group send never registers files: gateways that do not offer the type, or a repository library
 * the connector file references, are listed first, because their operations would fail or the
 * connector would miss points.
 */
@Component({
  selector: 'tdot-send-to-group',
  imports: [CoreModule, SharedRepositoryModule],
  providers: [ConnectorOperationsService],
  template: `
    <div class="modal-header dialog-header">
      <i c8yIcon="c8y-group"></i>
      <h4>{{ (isLibrary ? 'Send point library to a group' : 'Send connector file to a group') | translate }}</h4>
    </div>
    <div class="modal-body">
      <p>
        {{ (isLibrary ? 'Point library' : 'Connector file') | translate }}: <strong>{{ entry?.['name'] }}</strong> ·
        {{ file?.path }}
      </p>
      @switch (state()) {
        @case ('pick') {
          <c8y-form-group>
            <label for="tdot-group-search">{{ 'Group' | translate }}</label>
            <input id="tdot-group-search" class="form-control" [(ngModel)]="term" (ngModelChange)="search($event)"
              [placeholder]="'Search groups by name' | translate" />
          </c8y-form-group>
          <div class="list-group">
            @for (g of groups(); track g.id) {
              <button type="button" class="list-group-item" [class.active]="picked()?.id === g.id" (click)="pick(g)">
                {{ g['name'] }}
              </button>
            } @empty {
              @if (searchError(); as e) {
                <p class="text-danger" role="alert">{{ e }}</p>
              } @else {
                <p class="text-muted">{{ 'No group matches.' | translate }}</p>
              }
            }
          </div>
        }
        @case ('checked') {
          <p>{{ 'Group' | translate }}: <strong>{{ group()?.['name'] }}</strong></p>
          @if (deviceCount() === 0) {
            <p class="text-warning-dark">
              <i c8yIcon="exclamation-triangle"></i>
              {{ 'This group has no devices directly in it. Pick the group that holds the gateways.' | translate }}
            </p>
          } @else if (missing().length) {
            <p class="text-warning-dark">
              <i c8yIcon="exclamation-triangle"></i>
              {{ missing().length }} {{ 'of' | translate }} {{ deviceCount() }}
              {{ (libraries().length
                ? 'devices in this group lack this file or a point library it references. Add the file to each of them from its OT connectors tab first; that adds its point libraries too:'
                : 'devices in this group do not offer this file, so their operations will fail. Add the file to each of them from its OT connectors tab first:') | translate }}
            </p>
            <ul>
              @for (m of missing(); track m.device.id) {
                <li>{{ m.device['name'] }} <span class="text-muted">· {{ lacks(m) }}</span></li>
              }
            </ul>
          } @else if (deviceCount() === 1) {
            <p>{{ 'The one device in this group offers this file.' | translate }}</p>
          } @else {
            <p>{{ 'All' | translate }} {{ deviceCount() }} {{ 'devices in this group offer this file.' | translate }}</p>
          }
          @if (deviceCount() > 0 && libraries().length) {
            <p class="text-muted">
              {{ 'A group send does not send the point libraries the file references. If you changed one, send it to the group first:' | translate }}
              {{ libraryNames() }}
            </p>
          }
        }
        @case ('running') {
          <p><i c8yIcon="spinner" class="icon-spin"></i> {{ 'Creating the bulk operation' | translate }}…</p>
        }
        @case ('done') {
          <p class="text-success"><i c8yIcon="check-circle"></i> {{ doneText() }}</p>
        }
        @case ('error') {
          <p class="text-danger"><i c8yIcon="exclamation-circle"></i> {{ error() }}</p>
        }
      }
    </div>
    <div class="modal-footer">
      @switch (state()) {
        @case ('pick') {
          <button class="btn btn-default" type="button" (click)="close()">{{ 'Cancel' | translate }}</button>
          <button class="btn btn-primary" type="button" [class.btn-pending]="checking()" [disabled]="!picked() || checking()" (click)="check()">{{ 'Next' | translate }}</button>
        }
        @case ('checked') {
          <button class="btn btn-default" type="button" (click)="state.set('pick')">{{ 'Back' | translate }}</button>
          @if (deviceCount() > 0) {
            <button class="btn btn-primary" type="button" (click)="send()">{{ 'Send to the group' | translate }}</button>
          }
        }
        @case ('running') {
          <button class="btn btn-default" type="button" disabled>{{ 'Working' | translate }}</button>
        }
        @default {
          <button class="btn btn-primary" type="button" (click)="close()">{{ 'Close' | translate }}</button>
        }
      }
    </div>
  `,
})
export class SendToGroupComponent {
  private readonly ops = inject(ConnectorOperationsService);
  private readonly modalRef = inject(BsModalRef);

  /** Set by the opener. */
  entry?: IManagedObject;

  readonly state = signal<State>('pick');
  readonly term = signal('');
  readonly groups = signal<IManagedObject[]>([]);
  private readonly searches = new Latest();
  readonly searchError = signal<string | undefined>(undefined);
  readonly picked = signal<IManagedObject | undefined>(undefined);
  private readonly checks = new Latest();
  readonly checking = signal(false);
  /** The group the numbers of the step after Next are of, and the one Send to the group takes. */
  readonly group = signal<IManagedObject | undefined>(undefined);
  readonly missing = signal<MissingTypes[]>([]);
  readonly libraries = signal<IManagedObject[]>([]);
  readonly deviceCount = signal(0);
  readonly doneText = signal('');
  readonly error = signal('');

  get file(): ManagedFile | undefined {
    return fileOfType(this.entry?.['configurationType']);
  }

  get isLibrary(): boolean {
    return this.file?.kind === 'library';
  }

  libraryNames(): string {
    return this.libraries()
      .map(l => l['name'])
      .join(', ');
  }

  /** What a device lacks, for people. */
  lacks(missing: MissingTypes): string {
    return missing.types
      .map(type => {
        if (type === this.file?.type) {
          return 'this file';
        }
        const library = this.libraries().find(l => l['configurationType'] === type);
        return `point library ${library?.['name'] ?? fileOfType(type)?.name ?? type}`;
      })
      .join(', ');
  }

  constructor() {
    void this.search();
  }

  /** Lists the groups of the latest term; one that was picked and isn't among them is picked no more. */
  async search(term = this.term()): Promise<void> {
    const latest = this.searches.next();
    let found: IManagedObject[] = [];
    let error: string | undefined;
    try {
      found = await this.ops.findGroups(term);
    } catch (e) {
      error = errorText(e);
    }
    if (latest()) {
      this.groups.set(found);
      this.searchError.set(error);
      this.pick(stillListed(this.picked(), found));
    }
  }

  /** Another group than the one being checked ends that check: its numbers are not this one's. */
  pick(group: IManagedObject | undefined): void {
    if (group?.id !== this.picked()?.id) {
      this.checks.next();
      this.checking.set(false);
    }
    this.picked.set(group);
  }

  async check(): Promise<void> {
    const group = this.picked();
    if (!group) {
      return;
    }
    const file = this.file;
    if (!this.entry || !file) {
      return;
    }
    const latest = this.checks.next();
    this.checking.set(true);
    try {
      const libraries = file.kind === 'connector' ? await this.ops.librariesOf(this.entry) : [];
      const types = [file.type, ...libraries.map(l => l['configurationType'] as string)];
      const { devices, missing } = await this.ops.checkGroup(group.id, types);
      if (!latest()) {
        return;
      }
      this.group.set(group);
      this.libraries.set(libraries);
      this.deviceCount.set(devices);
      this.missing.set(missing);
      this.state.set('checked');
    } catch (e) {
      if (latest()) {
        this.error.set(errorText(e));
        this.state.set('error');
      }
    } finally {
      if (latest()) {
        this.checking.set(false);
      }
    }
  }

  async send(): Promise<void> {
    const group = this.group();
    if (!group || !this.entry) {
      return;
    }
    this.state.set('running');
    try {
      const bulk = await this.ops.sendToGroup(group.id, this.entry);
      this.doneText.set(
        `Bulk operation ${bulk.id} sends ${this.entry['name']} to ${group['name']}. Its progress is under Device control > Bulk operations.`
      );
      this.state.set('done');
    } catch (e) {
      this.error.set(errorText(e));
      this.state.set('error');
    }
  }

  close(): void {
    this.modalRef.hide();
  }
}
