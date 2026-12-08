/**
 * React Query retry rule. A refusal (401/403) or a missing record (404) will
 * not change on a second ask, and retrying it kept a refused page on its
 * skeleton for seconds before the message showed. Network failures and server
 * errors (5xx, timeouts) may be passing, so they still get one more try.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  if (status === 401 || status === 403 || status === 404) return false;
  return failureCount < 1;
}
