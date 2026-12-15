import { Component, OnInit, computed, inject, signal } from '@angular/core';
import type { IManagedObject } from '@c8y/client';
import { CoreModule, Permissions } from '@c8y/ngx-components';
import { BsModalService } from 'ngx-bootstrap/modal';

import type { Config } from '../../generated/config-builder';
import { type NamespaceIndex, indexNamespace } from '../../shared/namespace-file';
import { type ScanChoice, scanChoices } from '../../shared/namespace-match';
import { proposedPoint, pointKeysOf } from '../../shared/namespace-points';
import { canScan } from '../../shared/namespace-scan';
import { NamespaceService } from '../../shared/namespace.service';
import { canAddEntries } from '../../shared/permissions';
import { ScanDialogComponent } from '../../namespaces/scan-dialog.component';
import { UploadNamespaceComponent } from '../../namespaces/upload-namespace.component';
import { FormInputComponent, type InputOption } from '../form-parts';
import { NamespaceTreeComponent } from '../points/namespace-tree.component';
import { DrawerFrameComponent } from './drawer-parts';
import { EditorDrawer } from './editor-drawer';

/** What Browse gives back: the node's proposed point, and the data type the server reports. */
export interface BrowseResult {
  point: Config;
  serverType?: string;
  /** The scan's namespace table, which the point's ids are numbered in. */
  namespaces?: string[];
}

/**
 * Browse: picks a point's node in a namespace file of the device's server, the newest one of its
 * endpoint first. Without one, it offers an upload to users who may add entries and, on the tab of
 * a gateway that can scan, the Namespaces card's Scan; the list reloads when they finish.
 */
@Component({
  selector: 'tdot-browse',
  imports: [CoreModule, DrawerFrameComponent, FormInputComponent, NamespaceTreeComponent],
  host: { style: 'display: contents' },
  template: `
    <tdot-drawer-frame [title]="'Browse'" [subtitle]="endpoint" [buttons]="false">
      @if (loading()) {
        <c8y-loading />
      } @else if (loadError(); as e) {
        <div class="alert alert-danger" role="alert">{{ e }}</div>
      } @else {
        @if (!choices().length || (endpoint && !choices()[0].matches)) {
          <div class="d-flex flex-wrap a-i-center gap-8 m-b-16">
            <span class="text-warning-dark">{{ (choices().length ? 'No namespace file of this endpoint.' : 'No namespace file yet.') | translate }}</span>
            @if (scanAllowed) {
              <button type="button" class="btn btn-default btn-sm" (click)="scan()"><i c8yIcon="search"></i> {{ 'Scan the device' | translate }}</button>
            }
            @if (canAdd) {
              <button type="button" class="btn btn-default btn-sm" (click)="upload()"><i c8yIcon="upload"></i> {{ 'Upload a namespace file' | translate }}</button>
            }
          </div>
        }
        @if (choices().length) {
          <div class="row d-flex flex-wrap">
            <tdot-input [label]="'Namespace file' | translate" kind="choice" [options]="options()" [value]="fileId()" columns="col-xs-12 col-md-8" (valueChange)="openFile($any($event))" />
          </div>
        }
        @if (index(); as ix) {
          <tdot-namespace-tree [index]="ix" mode="pick" [picked]="picked()" style="height: 50vh" (pick)="picked.set($event)" />
        }
      }
      <ng-container footer>
        <button type="button" class="btn btn-default" (click)="cancel()">{{ 'Cancel' | translate }}</button>
        <button type="button" class="btn btn-primary" [disabled]="!picked()" (click)="use()">{{ 'Use node' | translate }}</button>
      </ng-container>
    </tdot-drawer-frame>
  `,
})
export class BrowseDrawerComponent extends EditorDrawer<BrowseResult> implements OnInit {
  private readonly namespaces = inject(NamespaceService);
  private readonly bsModal = inject(BsModalService);
  private readonly permissions = inject(Permissions);
  // initialState
  protocol = 'opcua';
  endpoint = '';
  /** On a gateway's tab: the gateway, whose scans are listed and which can scan its devices. */
  gateway?: IManagedObject;

  /** As the Namespaces card: a scan needs device control and a gateway that can scan. */
  get scanAllowed(): boolean {
    return !!this.gateway && canScan(this.gateway) && this.permissions.hasAnyRole(['ROLE_DEVICE_CONTROL_ADMIN']);
  }
  readonly canAdd = canAddEntries(roles => this.permissions.hasAnyRole(roles));
  readonly loading = signal(true);
  readonly loadError = signal<string | undefined>(undefined);
  readonly choices = signal<ScanChoice[]>([]);
  readonly fileId = signal<string | undefined>(undefined);
  readonly index = signal<NamespaceIndex | undefined>(undefined);
  readonly picked = signal<string | undefined>(undefined);
  readonly options = computed<InputOption[]>(() =>
    this.choices().map(c => ({ value: c.id, label: `${c.name} · ${c.endpoint}${c.scannedAt ? ' · ' + c.scannedAt.slice(0, 10) : ''}` }))
  );

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(undefined);
    try {
      const entries = await this.namespaces.list(this.gateway?.id === undefined ? undefined : String(this.gateway.id));
      this.choices.set(scanChoices(entries.map(e => ({ id: String(e.mo.id), meta: e.meta, lastUpdated: e.mo['lastUpdated'] })), this.protocol, this.endpoint));
      const first = this.choices()[0];
      if (first) {
        await this.openFile(first.id);
      }
    } catch (e) {
      this.loadError.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.loading.set(false);
    }
  }

  scan(): void {
    this.bsModal.show(ScanDialogComponent, {
      initialState: { gateway: this.gateway, onScanned: () => void this.load(), onOpen: () => void this.load() },
      class: 'modal-lg',
      ignoreBackdropClick: true,
    });
  }

  upload(): void {
    this.bsModal.show(UploadNamespaceComponent, { initialState: { onFinished: () => void this.load() }, ignoreBackdropClick: true });
  }

  async openFile(id: string | undefined): Promise<void> {
    if (!id) {
      return;
    }
    this.fileId.set(id);
    this.index.set(undefined);
    this.picked.set(undefined);
    try {
      this.index.set(indexNamespace(await this.namespaces.read(id)));
    } catch (e) {
      this.loadError.set(e instanceof Error ? e.message : String(e));
    }
  }

  protected unapplied(): boolean {
    return false;
  }

  use(): void {
    const index = this.index();
    const id = this.picked();
    const key = index && id ? pointKeysOf(index, id)[0] : undefined;
    const point = index && key ? proposedPoint(index, key) : undefined;
    if (point && index && id) {
      this.finish({ point, serverType: index.byId.get(id)?.datatype, namespaces: index.file.namespaces });
    }
  }
}
