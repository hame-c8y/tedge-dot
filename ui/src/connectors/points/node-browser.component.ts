import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import type { IManagedObject } from '@c8y/client';
import { CoreModule, Permissions } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';
import { BsModalService } from 'ngx-bootstrap/modal';

import type { Config } from '../../generated/config-builder';
import { type NamespaceIndex, indexNamespace } from '../../shared/namespace-file';
import { type ScanChoice, scanChoices } from '../../shared/namespace-match';
import { currentKey } from '../../shared/namespace-pick';
import { nodeOfKey, proposedPoint } from '../../shared/namespace-points';
import { canScan } from '../../shared/namespace-scan';
import { NamespaceService } from '../../shared/namespace.service';
import { canAddEntries } from '../../shared/permissions';
import { ScanDialogComponent } from '../../namespaces/scan-dialog.component';
import { UploadNamespaceComponent } from '../../namespaces/upload-namespace.component';
import { FillDrawerDirective } from '../drawers/drawer-parts';
import { FormInputComponent, type InputOption } from '../form-parts';
import { NamespaceTreeComponent } from './namespace-tree.component';

/** A picked node or field: its proposed point, and the data type the server reports for the node. */
export interface PickedNode {
  point: Config;
  serverType?: string;
  /** The scan's namespace table, which the point's ids are numbered in. */
  namespaces?: string[];
}

/**
 * Browse in a point's drawer: picks the point's node in a namespace file of the device's server,
 * the newest one of its endpoint first; in a library, of the first device here that uses the
 * library and has one. It offers only what fits the point's access, and marks what the point has
 * now. Without a namespace file, it offers an upload to users who may add entries and, on the
 * tab of a gateway that can scan, the Namespaces card's Scan; the list reloads when they finish.
 * The drawer reads the choice from `node` when its Use node is chosen.
 */
@Component({
  selector: 'tdot-node-browser',
  imports: [CoreModule, FillDrawerDirective, FormInputComponent, NamespaceTreeComponent],
  host: { class: 'd-block' },
  template: `
    @if (loading()) {
      <c8y-loading />
    } @else if (loadError(); as e) {
      <div class="alert alert-danger" role="alert">{{ e }}</div>
    } @else {
      @if (!choices().length || (endpoints().length && !choices()[0].matches)) {
        <div class="d-flex flex-wrap a-i-center gap-8 m-b-16">
          <span class="text-warning-dark">{{ missing() | translate }}</span>
          @if (scanAllowed()) {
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
        <tdot-namespace-tree [index]="ix" mode="pick" [method]="method()" [picked]="picked()" [current]="current()" tdotFillDrawer (pick)="picked.set($event)" />
      }
    }
  `,
})
export class NodeBrowserComponent implements OnInit {
  private readonly namespaces = inject(NamespaceService);
  private readonly bsModal = inject(BsModalService);
  private readonly permissions = inject(Permissions);

  readonly protocol = input('opcua');
  /** The servers whose namespace files come first, in this order. */
  readonly endpoints = input<readonly string[]>([]);
  readonly ofLibrary = input(false);
  /** The device to scan for the point: its own, or the only one that uses its library. */
  readonly device = input<string>();
  /** The point as the device gets it, and the namespace table its address is numbered in. */
  readonly point = input<Config>();
  readonly pointNamespaces = input<readonly string[]>();
  /** The point is a method by its access in force. */
  readonly method = input(false);
  /** On a gateway's tab: the gateway, whose scans these servers are in and which can scan its devices. */
  readonly gateway = input<IManagedObject>();

  /** As the Namespaces card: a scan needs device control and a gateway that can scan. */
  readonly scanAllowed = computed(() => {
    const gateway = this.gateway();
    return !!gateway && canScan(gateway) && this.permissions.hasAnyRole(['ROLE_DEVICE_CONTROL_ADMIN']);
  });
  readonly canAdd = canAddEntries(roles => this.permissions.hasAnyRole(roles));
  readonly loading = signal(true);
  readonly loadError = signal<string | undefined>(undefined);
  readonly choices = signal<ScanChoice[]>([]);
  readonly fileId = signal<string | undefined>(undefined);
  readonly index = signal<NamespaceIndex | undefined>(undefined);
  /** The key of the picked point. */
  readonly picked = signal<string | undefined>(undefined);
  readonly current = computed(() => {
    const index = this.index();
    return index && currentKey(index, this.point(), this.pointNamespaces());
  });
  readonly missing = computed(() => {
    if (!this.choices().length) {
      return gettext('No namespace file yet.');
    }
    return this.ofLibrary() ? gettext('No namespace file of a device that uses this library.') : gettext('No namespace file of this endpoint.');
  });
  readonly options = computed<InputOption[]>(() =>
    this.choices().map(c => ({ value: c.id, label: `${c.name} · ${c.endpoint}${c.scannedAt ? ' · ' + c.scannedAt.slice(0, 10) : ''}` }))
  );
  /** The picked node or field, or undefined while none is. */
  readonly node = computed<PickedNode | undefined>(() => {
    const index = this.index();
    const key = this.picked();
    const point = index && key ? proposedPoint(index, key) : undefined;
    return point && index && key ? { point, serverType: index.byId.get(nodeOfKey(key))?.datatype, namespaces: index.file.namespaces } : undefined;
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(undefined);
    try {
      const gateway = this.gateway()?.id;
      // Every file, not only the gateway's scans: an uploaded one names no gateway.
      const entries = await this.namespaces.list();
      const stored = entries.map(e => ({ id: String(e.mo.id), meta: e.meta, lastUpdated: e.mo['lastUpdated'] }));
      this.choices.set(scanChoices(stored, this.protocol(), this.endpoints(), gateway === undefined ? undefined : String(gateway)));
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
      initialState: { gateway: this.gateway(), preferredDevice: this.device(), chooseDevice: true, onScanned: () => void this.load(), onOpen: () => void this.load() },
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
}
