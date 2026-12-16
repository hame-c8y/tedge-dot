import { Injectable } from '@angular/core';

import { Handover, type PendingFile } from './pending-file';

/**
 * Hands a file to the editor, which opens it as a new entry (an uploaded file that needs fixing,
 * a copy of an entry, a library built from a namespace file) or as changes to a saved entry or to
 * a gateway's file (points added from a namespace file). It is for the editor that opens next: one
 * that opens for another file drops it, so that it never replaces a newer text later.
 */
@Injectable({ providedIn: 'root' })
export class PendingFileService extends Handover {
  /** A new file, if one was handed. */
  take(): PendingFile | undefined {
    return this.takeIf({});
  }

  /** Changes to the saved entry `entryId`, if they were handed. */
  takeFor(entryId: string): PendingFile | undefined {
    return this.takeIf({ entryId });
  }

  /** Changes to the file of `tabType` on the tab of `gatewayId`, if they were handed. */
  takeForTab(gatewayId: string, tabType: string | undefined): PendingFile | undefined {
    return this.takeIf({ gatewayId, tabType: tabType ?? '' });
  }
}
