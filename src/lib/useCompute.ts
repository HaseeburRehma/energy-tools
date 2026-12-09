"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { InputError } from "@/lib/csv/parse";
import { JOBS, type Job, type Jobs } from "@/lib/compute";

type Args<J extends Job> = Parameters<Jobs[J]>[0];
type Out<J extends Job> = ReturnType<Jobs[J]>;
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

/** A message the person can act on (bad file, bad input), as opposed to a bug. */
export class UserError extends Error {}
/** Thrown when a newer call replaced this one; callers ignore it. */
export class Superseded extends Error {}

/**
 * Runs a job from src/lib/compute.ts in a Web Worker. Only the latest call per hook wins:
 * an older call that finishes later is dropped. If the worker cannot start or crashes,
 * the job runs on the main thread instead, so the tool still works.
 */
export function useCompute() {
  const worker = useRef<Worker | null>(null);
  const pending = useRef(new Map<number, Pending>());
  const seq = useRef(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const map = pending.current;
    return () => { worker.current?.terminate(); worker.current = null; map.clear(); };
  }, []);

  const getWorker = useCallback((): Worker | null => {
    if (worker.current) return worker.current;
    if (typeof Worker === "undefined") return null;
    try {
      const w = new Worker(new URL("./compute.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<{ id: number; ok: boolean; value?: unknown; error?: string; input?: boolean }>) => {
        const p = pending.current.get(e.data.id);
        if (!p) return;
        pending.current.delete(e.data.id);
        if (e.data.ok) p.resolve(e.data.value);
        else p.reject(e.data.input ? new UserError(e.data.error) : new Error(e.data.error));
      };
      w.onerror = (e) => {
        e.preventDefault();
        for (const p of pending.current.values()) p.reject(new Error("worker crashed"));
        pending.current.clear();
        w.terminate();
        worker.current = null;
      };
      worker.current = w;
      return w;
    } catch { return null; }
  }, []);

  const run = useCallback(async <J extends Job>(job: J, args: Args<J>): Promise<Out<J>> => {
    const id = ++seq.current;
    setBusy(true);
    const direct = () => {
      try { return (JOBS[job] as (a: Args<J>) => Out<J>)(args); }
      catch (err) { throw err instanceof InputError ? new UserError(err.message) : err; }
    };
    try {
      const w = getWorker();
      let value: Out<J>;
      if (!w) value = direct();
      else {
        try {
          value = await new Promise<Out<J>>((resolve, reject) => {
            pending.current.set(id, { resolve: resolve as (v: unknown) => void, reject });
            w.postMessage({ id, job, args });
          });
        } catch (err) {
          if (err instanceof Error && err.message === "worker crashed") value = direct();
          else throw err;
        }
      }
      if (id !== seq.current) throw new Superseded();
      return value;
    } finally {
      if (id === seq.current) setBusy(false);
    }
  }, [getWorker]);

  /** Stop whatever is running (the worker is restarted on the next call) and drop its result. */
  const cancel = useCallback(() => {
    seq.current++;
    worker.current?.terminate();
    worker.current = null;
    for (const p of pending.current.values()) p.reject(new Superseded());
    pending.current.clear();
    setBusy(false);
  }, []);

  return { run, cancel, busy };
}

/** The message to show for a failed job. */
export function errorText(e: unknown, fallback = "Something went wrong while calculating. Reload the page and try again."): string {
  return e instanceof UserError ? e.message : fallback;
}
