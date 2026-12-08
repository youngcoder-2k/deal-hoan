import { after } from "next/server";

/**
 * Schedules non-blocking background work after the HTTP response is sent.
 * Falls back to a detached promise when executed outside Next.js request scope
 * (such as unit tests or CLI scripts).
 */
export function runInBackground(task: () => Promise<unknown>): void {
  const safeTask = () =>
    Promise.resolve()
      .then(task)
      .catch(() => {});

  try {
    after(safeTask);
  } catch {
    void safeTask();
  }
}
