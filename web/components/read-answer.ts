export const UNREADABLE_ANSWER = 'Could not read the answer. Try again.';
// Shown instead of the browser's own "Failed to fetch" when the request never got an answer.
export const NO_ANSWER = 'Could not reach the server. Try again.';

// A 2xx answer must be a JSON object: a cut-off body is an error, never empty data. A failed answer keeps the server's own message.
export async function readAnswer(res: Response): Promise<unknown> {
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error((body as { error?: string } | null)?.error || `Request failed (${res.status})`);
  if (typeof body !== 'object' || body === null) throw new Error(UNREADABLE_ANSWER);
  return body;
}

// The server's own words when it answered (call() adds the status), '' when the request never got an answer.
export const answeredMessage = (e: unknown): string => (e instanceof Error && (e as { status?: number }).status != null ? e.message : '');
