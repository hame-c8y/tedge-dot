import { Component, Injectable, InjectionToken, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { CoreModule } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';
import { CollapseDirective } from 'ngx-bootstrap/collapse';
import { PopoverDirective } from 'ngx-bootstrap/popover';
import { TooltipDirective } from 'ngx-bootstrap/tooltip';

import { PROTOCOL_IDS, coerce, getAt, protocolInfo, setAt, type Config } from '../generated/config-builder';
import { helpForPath } from '../generated/help';
import LIBRARY_SCHEMA from '../generated/point-library.schema.json';
import { type LibraryCatalog, type LibrarySource } from '../shared/libraries';
import { displayValue, keysWithoutField, labelOf, listText, listValue, shapeFields, tableKeys, type FieldChoice, type FieldKind, type ShapeField } from '../shared/form-model';
import { isSecretKey } from '../shared/secrets';
import { SwitchMemory, switched } from '../shared/switch-memory';
import { isDurationPath, tidyDuration } from '../shared/transmit';
import { type FieldProblem } from '../shared/validation';

// The parts every form of the editor is made of: the file being edited (FormState), a field, a
// help button, a fold, the fields of a protocol table and a device's point libraries. The drawers
// (a point's, Connector settings, Device settings, Library settings, Add device) build on them.
// They follow the docs site's config builder (site/src/components/tools/ConfigBuilder.tsx): the
// same model, options and help texts, in the Codex patterns of the Web SDK (c8y-form-group,
// c8y-messages, collapse, c8y-switch).

const LIBRARY = LIBRARY_SCHEMA.properties.library.properties as Record<string, { description?: string }>;
/** The grid columns of one field. */
export const FIELD_COLUMNS = 'col-xs-12 col-sm-6 col-md-3';
/** The grid columns of the fields of a part, such as a drawer's sections, when not the default. */
export const FORM_COLUMNS = new InjectionToken<string>('tdot form columns');

interface FormSource {
  config: () => Config;
  problems: () => readonly FieldProblem[];
  apply: (next: Config) => void;
  /** Fields without a value that must get one, when their errors don't show yet, as in Add device. */
  missing?: () => readonly string[];
  /** Follow-up changes to a field edit at `path`, such as a mode that must follow its policy. */
  adjust?: (next: Config, path: string) => Config;
  /** What applies while the field at `path` has no value of its own, and where it comes from. */
  inherited?: (path: string) => Inherited | undefined;
}

/** A value a field takes from elsewhere while it has none, shown as its placeholder and hint. */
export interface Inherited {
  text: string;
  hint: string;
}

/** The file being edited, shared by the form's parts. The form binds it before its parts exist. */
@Injectable()
export class FormState {
  private source: FormSource = { config: () => ({}), problems: () => [], apply: () => undefined };
  readonly config = computed<Config>(() => this.source.config());
  readonly errors = computed<ReadonlyMap<string, string>>(() => new Map(this.source.problems().map(p => [p.path, p.message])));
  /** The protocol of a connector file, or of a point library. */
  readonly protocol = computed<string>(() => this.config()['connector']?.protocol ?? this.config()['library']?.protocol ?? '');
  /** Sections the user opened or closed; the others follow their default. */
  private readonly toggled = signal<ReadonlyMap<string, boolean>>(new Map());

  bind(source: FormSource): void {
    this.source = source;
  }

  value(path: string): any {
    return getAt(this.config(), path);
  }

  error(path: string): string | undefined {
    return this.errors().get(path);
  }

  /** Whether the field at `path` must get a value and has none: it says Required, not yet an error. */
  missing(path: string): boolean {
    return !!this.source.missing?.().includes(path);
  }

  inherited(path: string): Inherited | undefined {
    return this.value(path) === undefined ? this.source.inherited?.(path) : undefined;
  }

  hasErrorUnder(prefix: string): boolean {
    return [...this.errors().keys()].some(path => path.startsWith(prefix));
  }

  /** Whether a value at one of `paths`, or under it, has an error. */
  hasErrorAt(paths: readonly string[]): boolean {
    return [...this.errors().keys()].some(path => paths.some(p => path === p || path.startsWith(`${p}/`)));
  }

  /** Forgets what the user opened or closed under `prefix`, when a drawer closes or shows another point. */
  resetOpen(prefix: string): void {
    const next = new Map([...this.toggled()].filter(([key]) => !key.startsWith(prefix)));
    if (next.size !== this.toggled().size) {
      this.toggled.set(next);
    }
  }

  help(path: string): string | undefined {
    const library = /^\/library\/([a-z_]+)$/.exec(path);
    return library ? LIBRARY[library[1]]?.description : helpForPath(path, this.protocol());
  }

  isOpen(key: string, byDefault: boolean): boolean {
    return this.toggled().get(key) ?? byDefault;
  }

  toggle(key: string, byDefault: boolean): void {
    const next = new Map(this.toggled());
    next.set(key, !this.isOpen(key, byDefault));
    this.toggled.set(next);
  }

  /** Keeps a section that opened by default open, so fixing what opened it does not close it. */
  keepOpen(key: string): void {
    if (!this.toggled().has(key)) {
      this.toggled.set(new Map(this.toggled()).set(key, true));
    }
  }

  /** Opens a section, also one the user closed: it holds what a problem asks for. */
  open(key: string): void {
    this.toggled.set(new Map(this.toggled()).set(key, true));
  }

  set(path: string, value: unknown): void {
    this.edit(config => {
      const next = setAt(config, path, value);
      return this.source.adjust ? this.source.adjust(next, path) : next;
    });
  }

  edit(change: (config: Config) => Config): void {
    this.source.apply(change(this.config()));
  }
}

/** The help button of a field or section: its text opens on focus, titled with the TOML key. */
@Component({
  selector: 'tdot-help',
  imports: [CoreModule, PopoverDirective],
  template: `
    @if (text()) {
      <button
        type="button"
        class="btn-help"
        [attr.aria-label]="('Help' | translate) + ': ' + label()"
        [popover]="text()! | translate"
        [popoverTitle]="title() ?? ''"
        placement="right"
        triggers="focus"
        container="body"
      ></button>
    }
  `,
})
export class FormHelpComponent {
  readonly text = input<string | undefined>();
  readonly label = input('');
  /** Usually the TOML key, so the help says what the field is called in the file. */
  readonly title = input<string>();
}

export type FormFieldKind = FieldKind | 'toggle';

/** One field: text, number, choice, switch, switch with a default, or a comma-separated list. */
@Component({
  selector: 'tdot-field',
  imports: [CoreModule, FormHelpComponent],
  host: { '[class]': 'columns()' },
  template: `
    <c8y-form-group class="form-group-sm" [hasError]="!!error()">
      <label [attr.for]="isSwitch() ? null : id()" [title]="key()">
        {{ name() | translate }}
        <tdot-help [text]="state.help(path())" [label]="name() | translate" [title]="key()" />
      </label>
      @switch (kind()) {
        @case ('check') {
          <div>
            <label class="c8y-switch" [title]="name() | translate">
              <input type="checkbox" [id]="id()" [checked]="value() === true" [disabled]="readonly()" (change)="setChecked($event)" />
              <span></span>
              <span>{{ (value() === true ? 'On' : 'Off') | translate }}</span>
            </label>
          </div>
        }
        @case ('toggle') {
          <div>
            <label class="c8y-switch" [title]="name() | translate">
              <input type="checkbox" [id]="id()" [checked]="value() ?? fallback()" [disabled]="readonly()" (change)="setToggle($event)" />
              <span></span>
              <span>{{ ((value() ?? fallback()) ? 'On' : 'Off') | translate }}</span>
            </label>
          </div>
        }
        @case ('choice') {
          <div class="c8y-select-wrapper">
            <select class="form-control" [id]="id()" [attr.aria-describedby]="id() + '-msg'" [disabled]="readonly()" (change)="setChoice($event)">
              <option value="" [selected]="value() === undefined">{{ inForce() ?? ('Not set' | translate) }}</option>
              @for (o of choices(); track o) {
                <option [value]="o" [selected]="o === shownChoice()">
                  {{ o }}@if (notes()[o]; as note) { ({{ note | translate }})}
                </option>
              }
            </select>
          </div>
        }
        @default {
          @if (secret()) {
            <div class="input-group">
              <input
                class="form-control"
                [type]="revealed() ? 'text' : 'password'"
                autocomplete="new-password"
                spellcheck="false"
                [id]="id()"
                [attr.aria-describedby]="id() + '-msg'"
                [value]="shown()"
                [readOnly]="readonly()"
                (input)="setText($event)"
                (blur)="leave()"
              />
              <span class="input-group-btn">
                <button
                  type="button"
                  class="btn btn-default"
                  [attr.aria-pressed]="revealed()"
                  [title]="(revealed() ? 'Hide' : 'Show') | translate"
                  [attr.aria-label]="((revealed() ? 'Hide' : 'Show') | translate) + ': ' + (name() | translate)"
                  (click)="revealed.set(!revealed())"
                >
                  <i [c8yIcon]="revealed() ? 'eye-slash' : 'eye'"></i>
                </button>
              </span>
            </div>
          } @else {
            <!-- A control beside the field, such as Browse, is projected next to it. -->
            <div class="d-flex gap-8">
              <input
                class="form-control"
                type="text"
                spellcheck="false"
                [id]="id()"
                [attr.aria-describedby]="id() + '-msg'"
                [attr.inputmode]="kind() === 'integer' || kind() === 'number' ? 'decimal' : null"
                [value]="shown()"
                [placeholder]="inForce() ?? (example() ? ('e.g.' | translate) + ' ' + example() : '')"
                [readOnly]="readonly()"
                (input)="setText($event)"
                (blur)="leave()"
              />
              <ng-content />
            </div>
          }
        }
      }
      <c8y-messages [attr.id]="id() + '-msg'" [helpMessage]="(state.missing(path()) ? 'Required' : (hint() ?? inherited()?.hint ?? (secret() && value() !== undefined ? secretHint : ''))) | translate">
        @if (error(); as e) {
          <c8y-message>{{ e }}</c8y-message>
        }
      </c8y-messages>
    </c8y-form-group>
  `,
})
export class FormFieldComponent {
  readonly state = inject(FormState);
  readonly path = input.required<string>();
  readonly label = input<string>();
  readonly kind = input<FormFieldKind>('text');
  readonly options = input<readonly unknown[]>([]);
  /** A word shown after an option, such as "deprecated". */
  readonly notes = input<Readonly<Record<string, string>>>({});
  /** An example of a valid value, shown as the placeholder. */
  readonly example = input<string>();
  /** A short note under the field, such as what an empty field means. */
  readonly hint = input<string>();
  /** The value in force when the field is empty, shown as the placeholder. */
  readonly placeholder = input<string>();
  /** For a list that may also be one text: a single entry is written as text. */
  readonly single = input(false);
  /** For a toggle: the value an absent key means. */
  readonly fallback = input(false);
  readonly columns = input(inject(FORM_COLUMNS, { optional: true }) ?? FIELD_COLUMNS);
  /** Shown, not edited: an inherited point. */
  readonly readonly = input(false);

  readonly key = computed(() => this.path().split('/').pop() ?? '');
  readonly name = computed(() => this.label() ?? labelOf(this.key()));
  readonly id = computed(() => `tdot${this.path().replace(/[^a-z0-9]+/gi, '-')}`);
  readonly isSwitch = computed(() => this.kind() === 'check' || this.kind() === 'toggle');
  /** A password, token or community: masked until shown. */
  readonly secret = computed(() => (this.kind() === 'text' || this.kind() === undefined) && isSecretKey(this.key()));
  readonly revealed = signal(false);
  readonly secretHint = gettext('Kept in the file as plain text, so everyone who can read the repository entry or the gateway\'s file sees it. A password_file on the gateway keeps it out of the file.');
  readonly value = computed(() => this.state.value(this.path()));
  readonly inherited = computed(() => this.state.inherited(this.path()));
  /** What an empty field shows: the value it inherits or got back when it was emptied, else the `placeholder`. */
  readonly inForce = computed(() => this.inherited()?.text ?? ((this.shown() === '' && this.textOf(this.value())) || this.placeholder()));
  readonly error = computed(() => this.state.error(this.path()));
  /** The options, plus the current value when the file holds one the form does not offer. */
  readonly choices = computed(() => {
    const options = this.options().map(String);
    const current = this.value();
    return current !== undefined && !options.includes(String(current)) ? [...options, String(current)] : options;
  });
  readonly shownChoice = computed(() => (this.value() === undefined ? '' : String(this.value())));

  private readonly switches = new SwitchMemory();
  /** What is being typed, kept while it still means the stored value ("1." while typing 1.5). */
  private readonly draft = signal<string | undefined>(undefined);
  /** The field that is typed in: its text stays until it is left, also when the file needs no value for it. */
  readonly typedAt = signal<string | undefined>(undefined);
  readonly shown = computed(() => {
    const draft = this.draft();
    const value = this.value();
    if (draft !== undefined && (this.typedAt() === this.path() || JSON.stringify(this.parse(draft)) === JSON.stringify(value))) {
      return draft;
    }
    return this.textOf(value);
  });

  setText(event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.draft.set(text);
    this.typedAt.set(this.path());
    this.state.set(this.path(), this.parse(text));
  }

  /** A duration then shows as the file has it: `10s` for the 10 that was typed. */
  leave(): void {
    this.typedAt.set(undefined);
    if (isDurationPath(this.path())) {
      this.draft.set(undefined);
    }
  }

  setChoice(event: Event): void {
    const text = (event.target as HTMLSelectElement).value;
    const option = this.options().find(o => String(o) === text);
    this.state.set(this.path(), text === '' ? undefined : (option ?? text));
    // Not set can give the value that was there, from the library: nothing changes, so nothing is rendered.
    (event.target as HTMLSelectElement).value = this.shownChoice();
  }

  setChecked(event: Event): void {
    this.state.set(this.path(), (event.target as HTMLInputElement).checked || undefined);
  }

  setToggle(event: Event): void {
    this.state.set(this.path(), switched(this.value(), (event.target as HTMLInputElement).checked, this.fallback(), this.switches));
  }

  private textOf(value: unknown): string {
    return this.kind() === 'list' ? listText(value) : displayValue(value);
  }

  private parse(text: string): unknown {
    if (this.kind() === 'list') {
      return listValue(text, this.single());
    }
    return coerce(isDurationPath(this.path()) ? tidyDuration(text) : text, this.kind());
  }
}

/** A collapsible part of the form, in the Codex collapse pattern: a legend-style toggle. */
@Component({
  selector: 'tdot-section',
  imports: [CoreModule, CollapseDirective, FormHelpComponent],
  template: `
    <div class="d-flex a-i-center">
      <button
        type="button"
        class="legend form-block btn-clean text-left flex-grow"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="regionId()"
        (click)="state.toggle(key(), defaultOpen())"
      >
        {{ title() | translate }}
        @if (detail(); as d) {
          <span class="text-muted m-l-4">{{ d | translate }}</span>
        }
        <i class="m-l-4" [c8yIcon]="open() ? 'chevron-up' : 'chevron-down'"></i>
      </button>
      <tdot-help [text]="help()" [label]="title() | translate" [title]="helpTitle()" />
    </div>
    <div class="collapse" role="region" [id]="regionId()" [collapse]="!open()" [isAnimated]="true">
      <ng-content />
    </div>
  `,
})
export class FormSectionComponent {
  readonly state = inject(FormState);
  /** What the open state is kept under: the path of the part. */
  readonly key = input.required<string>();
  readonly title = input.required<string>();
  readonly detail = input<string>();
  readonly help = input<string>();
  readonly helpTitle = input<string>();
  readonly defaultOpen = input(false);
  readonly open = computed(() => this.state.isOpen(this.key(), this.defaultOpen()));
  readonly regionId = computed(() => `tdot-section${this.key().replace(/[^a-z0-9]+/gi, '-')}`);

  constructor() {
    effect(() => {
      if (this.defaultOpen()) {
        const key = this.key();
        untracked(() => this.state.keepOpen(key));
      }
    });
  }
}

/**
 * The fields of a protocol table, from the builder's protocol shape. A table can be split over two
 * parts: the primary one shows the table's own error and the keys the form has no field for.
 */
@Component({
  selector: 'tdot-shape',
  imports: [CoreModule, FormFieldComponent],
  template: `
    @if (legend()) {
      <div class="legend form-block">{{ legend() | translate }}</div>
    }
    @if (primary()) {
      @if (state.error(base()); as e) {
        <div class="alert alert-danger" role="alert">{{ name() | translate }}: {{ e }}</div>
      }
      @for (t of tableErrors(); track t.key) {
        <div class="alert alert-danger" role="alert">{{ t.key }}: {{ t.error }}</div>
      }
    }
    <div class="row d-flex flex-wrap">
      @for (f of fields(); track f.key) {
        <tdot-field
          [path]="base() + '/' + f.key"
          [label]="f.label"
          [kind]="f.kind"
          [single]="!!f.single"
          [options]="f.options ?? []"
          [notes]="f.notes ?? {}"
          [example]="f.placeholder"
          [hint]="f.hint"
          [readonly]="readonly()"
        />
      } @empty {
        <p class="text-muted col-xs-12">{{ 'The form has no fields for this table on this protocol. Set them in the TOML view.' | translate }}</p>
      }
    </div>
    @if (primary() && extra().length) {
      <p class="text-muted small">{{ 'Also set, kept as is:' | translate }} @for (k of extra(); track k) {<code>{{ k }}</code> }</p>
    }
  `,
})
export class FormShapeComponent {
  readonly state = inject(FormState);
  readonly base = input.required<string>();
  readonly schema = input<any>();
  readonly legend = input('');
  /** What the table's error is about: the legend, or the table's own name where the fields have none. */
  readonly name = computed(() => this.legend() || labelOf(this.base().split('/').pop() ?? ''));
  /** Only these keys; without it, every key but `skip`. */
  readonly only = input<readonly string[]>();
  readonly skip = input<readonly string[]>([]);
  /** Keys offered as a choice, with their options and hint. */
  readonly choices = input<Readonly<Record<string, FieldChoice>>>({});
  readonly primary = input(true);
  /** Shown, not edited: an inherited point. */
  readonly readonly = input(false);
  private readonly allFields = computed(() => shapeFields(this.schema()));
  readonly fields = computed<ShapeField[]>(() => {
    const only = this.only();
    const skip = this.skip();
    const choices = this.choices();
    return this.allFields()
      .filter(f => (only ? only.includes(f.key) : !skip.includes(f.key)))
      .map(f => (choices[f.key] ? { ...f, kind: 'choice', placeholder: undefined, ...choices[f.key] } : f));
  });
  readonly extra = computed(() => keysWithoutField(this.state.value(this.base()), [...this.allFields().map(f => f.key), ...this.skip()]));
  /** The error of a table in the table as a whole, such as a text in its place. */
  readonly tableErrors = computed(() =>
    tableKeys(this.schema()).flatMap(key => {
      const error = this.state.error(`${this.base()}/${key}`);
      return error ? [{ key, error }] : [];
    })
  );
}

const LIBRARY_SOURCE: Record<LibrarySource, string> = {
  packaged: gettext('installed with tedge-dot'),
  repository: gettext('repository'),
  gateway: gettext('on this gateway'),
};

/**
 * A device's point libraries (`points_from`): an ordered list of names, added from the libraries
 * that exist for the file's protocol, so a reference cannot name one that does not.
 */
@Component({
  selector: 'tdot-libraries',
  imports: [CoreModule, TooltipDirective, FormHelpComponent],
  host: { '[class]': 'columns()' },
  template: `
    <c8y-form-group class="form-group-sm" [hasError]="!!error()">
      <label [for]="selectId()" title="points_from">
        {{ 'Point libraries' | translate }}
        <tdot-help [text]="state.help(path())" [label]="'Point libraries' | translate" title="points_from" />
      </label>
      @if (refs().length) {
        <ul class="list-group m-b-8">
          @for (ref of refs(); track $index; let i = $index; let first = $first; let last = $last) {
            <li class="list-group-item d-flex a-i-center p-t-4 p-b-4">
              <span class="flex-grow">
                <span class="text-muted m-r-4">{{ i + 1 }}.</span>
                <strong>{{ ref }}</strong>
                @if (sourceOf(ref); as source) {
                  <span class="d-block text-muted small">{{ source | translate }}</span>
                } @else {
                  <span class="d-block text-danger small">{{ 'not found' | translate }}</span>
                }
              </span>
              <button
                type="button"
                class="btn btn-clean btn-sm"
                [disabled]="first"
                [attr.aria-label]="('Move up' | translate) + ' ' + ref"
                [tooltip]="'Move up' | translate"
                [delay]="500"
                (click)="move(i, -1)"
              >
                <i c8yIcon="chevron-up"></i>
              </button>
              <button
                type="button"
                class="btn btn-clean btn-sm"
                [disabled]="last"
                [attr.aria-label]="('Move down' | translate) + ' ' + ref"
                [tooltip]="'Move down' | translate"
                [delay]="500"
                (click)="move(i, 1)"
              >
                <i c8yIcon="chevron-down"></i>
              </button>
              <button
                type="button"
                class="btn btn-dot btn-dot--danger"
                [attr.aria-label]="('Remove point library' | translate) + ' ' + ref"
                [tooltip]="'Remove point library' | translate"
                [delay]="500"
                (click)="removeAt(i)"
              >
                <i c8yIcon="minus-circle"></i>
              </button>
            </li>
          }
        </ul>
      }
      <div class="c8y-select-wrapper">
        <select class="form-control" [id]="selectId()" [attr.aria-describedby]="selectId() + '-msg'" [disabled]="!available().length" (change)="pick($event)">
          <option value="" selected>
            {{ (available().length ? 'Add a point library' : refs().length ? 'No other library for this protocol' : 'No library for this protocol') | translate }}
          </option>
          @for (name of available(); track name) {
            <option [value]="name">{{ name }}</option>
          }
        </select>
      </div>
      <c8y-messages [attr.id]="selectId() + '-msg'" [helpMessage]="'Applied in this order, then the points of the device itself. A point with an ID that exists patches it.' | translate">
        @if (error(); as e) {
          <c8y-message>{{ e }}</c8y-message>
        }
      </c8y-messages>
    </c8y-form-group>
  `,
})
export class FormLibrariesComponent {
  readonly state = inject(FormState);
  /** The device's path, such as /device/0. */
  readonly device = input.required<string>();
  readonly catalog = input<LibraryCatalog>();
  readonly columns = input('col-xs-12 col-md-6');

  readonly path = computed(() => `${this.device()}/points_from`);
  readonly selectId = computed(() => `tdot${this.path().replace(/[^a-z0-9]+/gi, '-')}`);
  readonly refs = computed<string[]>(() => {
    const value = this.state.value(this.path());
    return Array.isArray(value) ? value.map(String) : [];
  });
  readonly error = computed(() => this.state.error(this.path()));
  readonly available = computed(() => (this.catalog()?.names(this.state.protocol()) ?? []).filter(n => !this.refs().includes(n)));

  /** Where a library comes from, shown after its name. */
  sourceOf(ref: string): string | undefined {
    const known = this.catalog()?.get(this.state.protocol(), ref);
    return known && LIBRARY_SOURCE[known.source];
  }

  pick(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const name = select.value;
    select.value = '';
    if (name) {
      this.write([...this.refs(), name]);
    }
  }

  move(i: number, by: -1 | 1): void {
    const refs = [...this.refs()];
    [refs[i], refs[i + by]] = [refs[i + by], refs[i]];
    this.write(refs);
  }

  removeAt(i: number): void {
    this.write(this.refs().filter((_, j) => j !== i));
  }

  private write(refs: string[]): void {
    this.state.set(this.path(), refs.length ? refs : undefined);
  }
}


/** An option of `tdot-input`'s choice: the value written and what the list shows. */
export interface InputOption {
  value: string;
  label: string;
}

/** Every protocol, for the dropdowns that choose one; the preview ones say so. */
export const PROTOCOL_OPTIONS: readonly InputOption[] = PROTOCOL_IDS.map(id => {
  const info = protocolInfo(id);
  return { value: id, label: `${info.label}${info.preview ? ' (preview)' : ''}` };
});

let inputIds = 0;

/**
 * A field that shows `value` and emits each change, for values that a plain function writes into
 * the file, such as the cards of a point and the choices of the drawers. An empty field emits
 * undefined.
 */
@Component({
  selector: 'tdot-input',
  imports: [CoreModule],
  host: { '[class]': 'columns()' },
  template: `
    <c8y-form-group class="form-group-sm" [hasError]="!!error()">
      <label [for]="id">{{ label() | translate }}</label>
      @switch (kind()) {
        @case ('choice') {
          <div class="c8y-select-wrapper">
            <select class="form-control" [id]="id" [attr.aria-describedby]="id + '-msg'" [disabled]="readonly()" (change)="emit($event)">
              @if (placeholder() !== undefined) {
                <option value="" [disabled]="needed()" [selected]="shown() === ''">{{ placeholder() }}</option>
              }
              @for (o of choices(); track o.value) {
                <option [value]="o.value" [selected]="o.value === shown()">{{ o.label | translate }}</option>
              }
            </select>
          </div>
        }
        @default {
          <input
            class="form-control"
            [type]="kind() === 'password' && !revealed() ? 'password' : kind() === 'number' ? 'number' : 'text'"
            [id]="id"
            [attr.aria-describedby]="id + '-msg'"
            [value]="shown()"
            [placeholder]="placeholder() ?? ''"
            [readOnly]="readonly()"
            (input)="live() && emit($event)"
            (change)="emit($event)"
          />
        }
      }
      <c8y-messages [id]="id + '-msg'" [helpMessage]="error() ? '' : (hint() ?? '')">
        @if (error(); as message) {
          <c8y-message>{{ message }}</c8y-message>
        }
      </c8y-messages>
    </c8y-form-group>
  `,
})
export class FormInputComponent {
  readonly label = input.required<string>();
  readonly value = input<unknown>();
  /** `list`: names with commas between them, one as a text and more as a list. */
  readonly kind = input<'text' | 'number' | 'password' | 'choice' | 'list'>('text');
  readonly options = input<readonly InputOption[]>([]);
  readonly placeholder = input<string>();
  readonly hint = input<string>();
  readonly error = input<string>();
  readonly readonly = input(false);
  /** For a choice that has to be made: the placeholder can't be chosen. */
  readonly needed = input(false);
  /** Reports a text while it is typed, for one a button waits for, and not only when the field is left. */
  readonly live = input(false);
  readonly columns = input(inject(FORM_COLUMNS, { optional: true }) ?? FIELD_COLUMNS);
  readonly valueChange = output<string | number | string[] | undefined>();

  readonly id = `tdot-input-${++inputIds}`;
  readonly revealed = signal(false);
  /** The typed names, kept while they still mean the value, so that a comma isn't taken away. */
  private readonly draft = signal<string | undefined>(undefined);
  readonly shown = computed(() => {
    const value = this.value();
    if (this.kind() !== 'list') {
      return value === undefined || value === null ? '' : String(value);
    }
    const draft = this.draft();
    const stored = listText(value);
    return draft !== undefined && listText(listValue(draft)) === stored ? draft : stored;
  });
  /** The options, plus the current value when it is none of them. */
  readonly choices = computed<InputOption[]>(() => {
    const current = this.shown();
    const options = [...this.options()];
    return current && !options.some(o => o.value === current) ? [...options, { value: current, label: current }] : options;
  });

  emit(event: Event): void {
    const typed = (event.target as HTMLInputElement | HTMLSelectElement).value;
    const text = typed.trim();
    if (this.kind() === 'list') {
      this.draft.set(typed);
      this.valueChange.emit(listValue(text, true));
    } else if (text === '') {
      this.valueChange.emit(undefined);
    } else if (this.kind() === 'number') {
      const n = Number(text);
      this.valueChange.emit(Number.isFinite(n) ? n : text);
    } else {
      this.valueChange.emit(text);
    }
    if (this.kind() !== 'list' && event.type === 'change') {
      // The value decides what the field shows, also when the change is asked about first, or not made,
      // and when what was typed means the value it had: 10 for `10s`.
      (event.target as HTMLInputElement | HTMLSelectElement).value = this.shown();
    }
  }
}
