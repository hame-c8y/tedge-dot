/**
 * A file on its way to the editor, and which editor it is for. PendingFileService
 * (pending-file.service.ts) is its one place in the app.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import type { FileKind } from './naming';

export interface PendingFile {
  kind: FileKind;
  /** The file name, without `.toml`. */
  fileName: string;
  /** Without it, the editor keeps its own text, such as a tab, whose draft can be newer. */
  text?: string;
  /** The device the form opens on, by name; one the file doesn't have leaves it on the first. */
  device?: string;
  /** The entry's name, description and device type; the name defaults to the file name. */
  name?: string;
  description?: string;
  deviceType?: string;
  /** For a copy: the name of the entry it was made from. */
  copyOf?: string;
  /** For changes to a saved entry: its id. The editor opens that entry with `text` instead. */
  entryId?: string;
  /** Shown above the editor until the file is saved, e.g. where the changes came from. */
  note?: string;
  /** For a file on a gateway's OT connectors tab: its type and the gateway. The tab takes `text` as a change. */
  tabType?: string;
  gatewayId?: string;
}

/** What an editor shows: a saved entry, a gateway's file on its tab, or, with neither, a new file. */
export type EditorTarget = Pick<PendingFile, 'entryId' | 'tabType' | 'gatewayId'>;

/** Whether `file` was handed for this editor. Two gateways can have a file of the same type. */
export function isFor(file: PendingFile, editor: EditorTarget): boolean {
  return file.entryId === editor.entryId && file.tabType === editor.tabType && (file.tabType === undefined || file.gatewayId === editor.gatewayId);
}

/** One file on its way to the editor that opens next: one that opens for another file drops it. */
export class Handover {
  private pending?: PendingFile;
  /** The file the last editor to open took. */
  private taken?: PendingFile;

  hand(file: PendingFile): void {
    this.pending = file;
    this.taken = undefined;
  }

  /** The file, if it was handed for `editor`. */
  takeIf(editor: EditorTarget): PendingFile | undefined {
    const file = this.pending;
    this.pending = undefined;
    this.taken = file && isFor(file, editor) ? file : undefined;
    return this.taken;
  }

  /**
   * An editor that took `file` can't open, as its entry can't be read: the file waits for the next
   * opening, unless another editor opened or another file was handed since.
   */
  giveBack(file: PendingFile): void {
    if (this.taken === file) {
      this.hand(file);
    }
  }
}
