import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { CoreModule } from '@c8y/ngx-components';

import { type NamespaceIndex, type NamespaceNode, type TreeRow, treeRows, visibleNodes, whyNoPoints } from '../../shared/namespace-file';
import { type Selection, checkState, pointKeysOf, pointKeysTaken, toggleNode } from '../../shared/namespace-points';

/**
 * A namespace file's tree, searchable. In `pick` mode a node that gives a point is picked, as
 * Browse in a point's drawer does; in `check` mode nodes are ticked, as Add device's Browse server
 * does, with the namespace picker's selection rules. A click on any other node with nodes below it,
 * such as a folder, opens or closes it. A variable or method without a point says why, as in the
 * namespace picker.
 */
@Component({
  selector: 'tdot-namespace-tree',
  imports: [CoreModule],
  host: { class: 'd-flex d-col min-height-0' },
  template: `
    <div class="input-group input-group-sm m-b-8">
      <input type="search" class="form-control" [placeholder]="'Search nodes' | translate" [attr.aria-label]="'Search nodes' | translate" [value]="term()" (input)="term.set($any($event.target).value)" />
      <span class="input-group-addon"><i c8yIcon="search"></i></span>
    </div>
    <ul class="list-unstyled m-0 inner-scroll flex-grow" role="tree" [attr.aria-label]="'Namespace' | translate">
      @for (row of rows(); track row.id) {
        @let node = nodeOf(row.id);
        <li role="treeitem" class="d-flex a-i-center p-t-4 p-b-4" [attr.aria-level]="row.depth + 1" [attr.aria-expanded]="row.hasChildren ? row.expanded : null" [style.padding-left.px]="row.depth * 16">
          @if (row.hasChildren) {
            <button type="button" class="btn-clean m-r-4" [attr.aria-label]="((row.expanded ? 'Close' : 'Open') | translate) + ' ' + nameOf(row.id)" (click)="toggle(row)">
              <i [c8yIcon]="row.expanded ? 'chevron-down' : 'chevron-right'"></i>
            </button>
          } @else {
            <span class="m-r-4" style="display: inline-block; width: 14px"></span>
          }
          @if (mode() === 'check') {
            <label class="c8y-checkbox m-r-4" [title]="takes(row.id) ? '' : ('No points' | translate)">
              <input type="checkbox" [checked]="stateOf(row.id) === 'all'" [indeterminate]="stateOf(row.id) === 'some'" [disabled]="!takes(row.id)" (change)="check(row.id)" />
              <span></span>
            </label>
          }
          <button
            type="button"
            class="btn-clean text-left flex-grow text-truncate"
            [class.text-muted]="!takes(row.id) && !row.hasChildren"
            [class.text-bold]="row.id === picked()"
            [attr.aria-current]="row.id === picked() ? 'true' : null"
            [disabled]="!canPick(row.id) && !row.hasChildren"
            (click)="canPick(row.id) ? choose(row.id) : toggle(row)"
          >
            {{ nameOf(row.id) }}
          </button>
          @if (node && whyNoPoints(node); as why) {
            <i c8yIcon="ban" class="text-muted m-l-8" role="img" [title]="why" [attr.aria-label]="why"></i>
          }
          <small class="text-muted text-nowrap m-l-8">{{ node?.datatype }}{{ node && writable(node) ? ' · writable' : '' }}</small>
        </li>
      } @empty {
        <li class="text-muted p-8">{{ 'No node matches.' | translate }}</li>
      }
    </ul>
  `,
})
export class NamespaceTreeComponent {
  readonly whyNoPoints = whyNoPoints;
  readonly index = input.required<NamespaceIndex>();
  readonly mode = input<'pick' | 'check'>('pick');
  /** Pick mode: the picked node. */
  readonly picked = input<string>();
  /** Check mode: the checked point keys. */
  readonly selection = input<Selection>(new Map());
  /** Pick mode: the node picked, or undefined when a search hides it. */
  readonly pick = output<string | undefined>();
  readonly selectionChange = output<Map<string, object>>();

  readonly term = signal('');
  private readonly expanded = signal<ReadonlySet<string>>(new Set());
  private readonly collapsed = signal<ReadonlySet<string>>(new Set());

  readonly visible = computed(() => {
    const text = this.term().trim();
    return text ? visibleNodes(this.index(), { text }) : undefined;
  });
  readonly rows = computed<TreeRow[]>(() => treeRows(this.index(), this.expanded(), this.visible(), this.collapsed()));

  constructor() {
    // Another file: its roots and their children show at first.
    effect(() => {
      const roots = this.index().roots;
      untracked(() => {
        this.expanded.set(new Set(roots));
        this.collapsed.set(new Set());
      });
    });
    // A search that hides the picked node: Use node would take one nobody sees.
    effect(() => {
      const picked = this.picked();
      if (picked && this.visible()?.has(picked) === false) {
        this.pick.emit(undefined);
      }
    });
  }

  nameOf(id: string): string {
    const node = this.nodeOf(id);
    return node?.display_name || node?.browse_name || id;
  }

  nodeOf(id: string): NamespaceNode | undefined {
    return this.index().byId.get(id);
  }

  takes(id: string): boolean {
    return pointKeysTaken(this.index(), id).length > 0;
  }

  /** Whether a click on the node's name picks or ticks it: one that gives points itself, not one above such nodes. */
  canPick(id: string): boolean {
    return pointKeysOf(this.index(), id).length > 0;
  }

  choose(id: string): void {
    if (this.mode() === 'pick') {
      this.pick.emit(id);
    } else {
      this.check(id);
    }
  }

  stateOf(id: string) {
    return checkState(this.index(), this.selection(), id);
  }

  writable(node: NamespaceNode): boolean {
    return ((node.user_access_level ?? node.access_level ?? 0) & 2) === 2;
  }

  toggle(row: TreeRow): void {
    if (this.visible()) {
      const next = new Set(this.collapsed());
      row.expanded ? next.add(row.id) : next.delete(row.id);
      this.collapsed.set(next);
    } else {
      const next = new Set(this.expanded());
      row.expanded ? next.delete(row.id) : next.add(row.id);
      this.expanded.set(next);
    }
  }

  check(id: string): void {
    this.selectionChange.emit(toggleNode(this.index(), this.selection(), id));
  }
}
