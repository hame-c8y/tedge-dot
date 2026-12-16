import { nameAfterUpload } from './upload-name';

describe('the name of an uploaded file', () => {
  it('fills an empty name', () => {
    expect(nameAfterUpload({ name: ' ' }, 'press-a.toml')).toEqual({ name: 'press-a', fromUpload: 'press-a' });
  });

  it('goes with its upload: the next one brings its own, none leaves the field empty', () => {
    const first = nameAfterUpload({ name: '' }, 'press-a.toml');
    expect(nameAfterUpload(first, 'mixer-b.TOML')).toEqual({ name: 'mixer-b', fromUpload: 'mixer-b' });
    expect(nameAfterUpload(first, undefined)).toEqual({ name: '', fromUpload: undefined });
  });

  it('never replaces a name the user typed or changed', () => {
    expect(nameAfterUpload({ name: 'line2-press' }, 'press-a.toml')).toEqual({ name: 'line2-press' });
    expect(nameAfterUpload({ name: 'press-a2', fromUpload: 'press-a' }, 'mixer-b.toml')).toEqual({ name: 'press-a2' });
    expect(nameAfterUpload({ name: 'press-a2', fromUpload: 'press-a' }, undefined)).toEqual({ name: 'press-a2' });
  });
});
