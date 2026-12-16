/**
 * What went wrong, as a text for the user. The platform's client throws `{ res, data }` for a
 * refused request, not an Error: `data` is the server's answer, `res` the response.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */

const textOf = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** An error's message, or the server's, else the HTTP status. */
export function errorText(e: unknown): string {
  if (e instanceof Error) {
    return e.message;
  }
  if (typeof e === 'object' && e !== null) {
    const { res, data, message } = e as { res?: { status?: unknown; statusText?: unknown }; data?: unknown; message?: unknown };
    const said = textOf(data) ?? textOf((data as { message?: unknown } | null | undefined)?.message) ?? textOf(message);
    if (said) {
      return said;
    }
    if (res?.status !== undefined) {
      return [`HTTP ${String(res.status)}`, textOf(res.statusText)].filter(Boolean).join(' ');
    }
    return 'The request failed.';
  }
  return String(e);
}
