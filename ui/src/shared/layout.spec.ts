import { COMPACT_FORM, isCompactForm, lastValueFits } from './layout';

describe('isCompactForm', () => {
  it('is compact below the threshold only', () => {
    expect(isCompactForm(COMPACT_FORM - 1)).toBe(true);
    expect(isCompactForm(COMPACT_FORM)).toBe(false);
    expect(isCompactForm(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe('lastValueFits', () => {
  it('needs room for the columns that always show and its own', () => {
    expect(lastValueFits(480, 380, 100)).toBe(true);
    expect(lastValueFits(479, 380, 100)).toBe(false);
    expect(lastValueFits(Number.POSITIVE_INFINITY, 380, 100)).toBe(true);
  });
});
