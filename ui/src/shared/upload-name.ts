/**
 * The name Add file takes from an uploaded file.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */

/** The name field, and what an upload put into it, if one did. */
export interface UploadName {
  name: string;
  fromUpload?: string;
}

/**
 * The name after `picked` was uploaded, or after the upload went (undefined). A name an upload set
 * goes with that upload; one the user typed or changed stays.
 */
export function nameAfterUpload(current: UploadName, picked: string | undefined): UploadName {
  if (current.name.trim() && current.name !== current.fromUpload) {
    return { name: current.name };
  }
  const name = picked?.replace(/\.toml$/i, '');
  return { name: name ?? '', fromUpload: name };
}
