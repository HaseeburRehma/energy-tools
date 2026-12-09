import Link from "next/link";

export default function NotFound() {
  return (
    <div className="panel" style={{ maxWidth: 560, margin: "40px auto" }}>
      <h1 style={{ fontSize: "1.5rem" }}>Page not found</h1>
      <p className="muted">There is no page at this address. The three tools are here:</p>
      <div className="row">
        <Link className="btn" href="/household">Household</Link>
        <Link className="btn" href="/solar">Solar + battery</Link>
        <Link className="btn" href="/meter">Meter check</Link>
      </div>
    </div>
  );
}
