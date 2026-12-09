// Runs the tools' calculations off the main thread. Messages: { id, job, args } -> { id, ok, value | error }.
import { InputError } from "@/lib/csv/parse";
import { JOBS, type Job } from "@/lib/compute";

self.onmessage = (e: MessageEvent<{ id: number; job: Job; args: unknown }>) => {
  const { id, job, args } = e.data;
  try {
    const fn = JOBS[job] as (a: unknown) => unknown;
    if (typeof fn !== "function") throw new Error(`Unknown job ${String(job)}`);
    self.postMessage({ id, ok: true, value: fn(args) });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err), input: err instanceof InputError });
  }
};
