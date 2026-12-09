"use client";
import Link from "next/link";

/** Shown if a page crashes. Files stay on the device, so trying again is safe. */
export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="panel" style={{ maxWidth: 560, margin: "40px auto" }} role="alert">
      <h1 style={{ fontSize: "1.5rem" }}>This page stopped working</h1>
      <p className="muted">Something in the page failed. Nothing was sent anywhere. Try again, or open the file again if you had one open.</p>
      <div className="row">
        <button type="button" className="primary" onClick={reset}>Try again</button>
        <Link className="btn" href="/">Go to the start page</Link>
      </div>
    </div>
  );
}
