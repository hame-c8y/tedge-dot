import { Handover, type PendingFile, isFor } from './pending-file';

const file = (target: Partial<PendingFile>): PendingFile => ({ kind: 'connector', fileName: 'press9', text: '', ...target });

describe('a file handed to the editor', () => {
  it('is for the entry, the new file or the tab it was handed for', () => {
    expect(isFor(file({}), {})).toBe(true);
    expect(isFor(file({}), { entryId: '12' })).toBe(false);
    expect(isFor(file({ entryId: '12' }), { entryId: '12' })).toBe(true);
    expect(isFor(file({ entryId: '12' }), { entryId: '13' })).toBe(false);
    expect(isFor(file({ entryId: '12' }), {})).toBe(false);
  });

  it('is for one gateway, also when another one has a file of the same type', () => {
    const handed = file({ tabType: 'tedge-dot-press9', gatewayId: '1' });
    expect(isFor(handed, { tabType: 'tedge-dot-press9', gatewayId: '1' })).toBe(true);
    expect(isFor(handed, { tabType: 'tedge-dot-press9', gatewayId: '2' })).toBe(false);
    expect(isFor(handed, { tabType: 'tedge-dot-filler2', gatewayId: '1' })).toBe(false);
    expect(isFor(handed, { tabType: '', gatewayId: '1' })).toBe(false);
    expect(isFor(handed, {})).toBe(false);
  });
});

describe('handing a file over', () => {
  const edits = file({ entryId: '12', text: '# edited', device: 'Line2' });
  const handed = () => {
    const handover = new Handover();
    handover.hand(edits);
    return handover;
  };

  it('is for the next editor only', () => {
    const handover = handed();
    expect(handover.takeIf({ entryId: '12' })).toBe(edits);
    expect(handover.takeIf({ entryId: '12' })).toBeUndefined();
  });

  it('is dropped by an editor that opens for another file', () => {
    const handover = handed();
    expect(handover.takeIf({})).toBeUndefined();
    expect(handover.takeIf({ entryId: '12' })).toBeUndefined();
  });

  it("waits for the next opening when the entry can't be read", () => {
    const handover = handed();
    for (let i = 0; i < 2; i++) {
      expect(handover.takeIf({ entryId: '12' })).toBe(edits);
      handover.giveBack(edits);
    }
    expect(handover.takeIf({ entryId: '13' })).toBeUndefined();
    expect(handover.takeIf({ entryId: '12' })).toBeUndefined();
  });

  it('does not come back over a later editor or a later file', () => {
    const late = handed();
    late.takeIf({ entryId: '12' });
    late.takeIf({ entryId: '13' });
    late.giveBack(edits);
    expect(late.takeIf({ entryId: '12' })).toBeUndefined();

    const uploaded = file({ text: '# uploaded' });
    const other = handed();
    other.takeIf({ entryId: '12' });
    other.hand(uploaded);
    other.giveBack(edits);
    expect(other.takeIf({})).toBe(uploaded);
  });
});
