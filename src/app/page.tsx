import Link from "next/link";

export default function Home() {
  return (
    <>
      <h1>Free energy tools that run in your browser</h1>
      <p className="lead">
        Three small tools built from three open studies. Open your own file or try the example data. All the
        calculations happen on your device: nothing you open here is uploaded.
      </p>
      <div className="grid3" style={{ marginTop: 28 }}>
        <Link href="/household" className="card toolcard">
          <h2>Household: spot unusual days</h2>
          <p className="muted">
            Open your smart-meter export. See what each day was expected to use, the usual range, and which days were
            unusually high or low, in kWh and in money.
          </p>
          <span className="go">Open the household tool →</span>
        </Link>
        <Link href="/solar" className="card toolcard">
          <h2>Solar + battery for load-shedding</h2>
          <p className="muted">
            For homes in Pakistan: compare a UPS, solar, and solar with a battery on your feeder&apos;s real
            load-shedding schedule. Bill, outage hours covered, and payback. In English and Urdu.
          </p>
          <span className="go">Open the solar tool →</span>
        </Link>
        <Link href="/meter" className="card toolcard">
          <h2>Meter check: find bad readings</h2>
          <p className="muted">
            Open hourly readings from a building meter. Find zeros, frozen values, spikes and hours far from normal,
            each with a plain reason and what to check first.
          </p>
          <span className="go">Open the meter check →</span>
        </Link>
      </div>
      <h2>Why trust these numbers?</h2>
      <p>
        Each tool uses the same calculations as a study whose code and results are public, and automatic tests check
        that the website gives the same answers as the study. Each page says what the tool can and cannot tell you.{" "}
        <Link href="/about">Read how each tool works</Link>.
      </p>
    </>
  );
}
