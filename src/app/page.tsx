import Link from "next/link";
import { GaugeIcon, HouseIcon, LockIcon, SunIcon } from "@/components/Icons";

// Small drawings of what each tool shows. Decorative: the text beside them says the same.
function HouseholdArt() {
  const used = [30, 34, 31, 36, 33, 35, 32, 30, 33, 58, 34, 31, 29, 33, 35, 32, 30, 14, 31, 34];
  const x = (i: number) => 8 + i * 11.8;
  const y = (v: number) => 82 - v;
  const line = used.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v)}`).join("");
  return (
    <svg viewBox="0 0 240 90" aria-hidden="true" className="art">
      <path d={`M8,${y(44)} L232,${y(42)} L232,${y(22)} L8,${y(24)} Z`} fill="var(--band)" />
      <path d={line} fill="none" stroke="var(--blue)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <path d={`M${x(9)},${y(58) - 9}l6,9h-12z`} fill="var(--orange)" stroke="var(--raised)" strokeWidth="1.5" />
      <path d={`M${x(17)},${y(14) + 9}l6,-9h-12z`} fill="var(--violet)" stroke="var(--raised)" strokeWidth="1.5" />
    </svg>
  );
}

function SolarArt() {
  const off = new Set([3, 9, 15, 21]);
  const w = 224 / 24;
  const sun = Array.from({ length: 25 }, (_, i) => {
    const h = i;
    const s = h > 6 && h < 18 ? Math.sin(((h - 6) / 12) * Math.PI) : 0;
    return `${i ? "L" : "M"}${(8 + h * w).toFixed(1)},${(62 - s * 46).toFixed(1)}`;
  }).join("");
  return (
    <svg viewBox="0 0 240 90" aria-hidden="true" className="art">
      {Array.from({ length: 24 }, (_, h) => (
        <rect key={h} x={8 + h * w + 1} y={68} width={w - 2} height={14} rx={2} fill={off.has(h) ? "var(--ink)" : "var(--line)"} />
      ))}
      <path d={sun} fill="none" stroke="var(--orange)" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function MeterArt() {
  const v = [40, 52, 46, 58, 44, 50, 47, 47, 47, 47, 47, 47, 55, 42, 50, 78, 49, 45, 53, 48];
  const x = (i: number) => 8 + i * 11.8;
  const y = (k: number) => 92 - k;
  const line = v.map((k, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(k)}`).join("");
  return (
    <svg viewBox="0 0 240 90" aria-hidden="true" className="art">
      <rect x={x(6) - 4} y={8} width={x(11) - x(6) + 8} height={78} rx={4} fill="color-mix(in srgb, var(--orange) 14%, transparent)" />
      <path d={line} fill="none" stroke="var(--blue)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(15)} cy={y(78)} r="4.5" fill="var(--orange)" stroke="var(--raised)" strokeWidth="1.5" />
    </svg>
  );
}

const TOOLS = [
  {
    href: "/household", Icon: HouseIcon, Art: HouseholdArt, title: "Spot unusual days at home",
    who: "For anyone with a smart-meter export",
    text: "See what each day was expected to use, the normal range, and which days were unusually high or low, in kWh and in money.",
    go: "Check my home",
  },
  {
    href: "/solar", Icon: SunIcon, Art: SolarArt, title: "Size solar and a battery for load-shedding",
    who: "For homes in Pakistan, in English and اردو",
    text: "Pick your feeder or tap your outage hours, enter your bills, and compare a UPS, solar, and solar with a battery: cover, bill and payback.",
    go: "Compare options",
  },
  {
    href: "/meter", Icon: GaugeIcon, Art: MeterArt, title: "Find bad readings in meter data",
    who: "For building and energy managers",
    text: "Open hourly readings. Get zeros, frozen values, spikes and hours far from normal, each with a plain reason and what to check first.",
    go: "Check a meter",
  },
];

export default function Home() {
  return (
    <>
      <section className="hero">
        <h1>Answers from your own electricity data, without sending it anywhere</h1>
        <p className="lead">
          Three free tools built from three open studies. Open your own file or start with example data. Every
          calculation runs in this browser tab.
        </p>
      </section>

      <div className="tools">
        {TOOLS.map(({ href, Icon, Art, title, who, text, go }) => (
          <Link key={href} href={href} className="tool">
            <Art />
            <div className="tool-body">
              <span className="tool-icon"><Icon /></span>
              <h2>{title}</h2>
              <p className="who">{who}</p>
              <p>{text}</p>
              <span className="tool-go">{go}</span>
            </div>
          </Link>
        ))}
      </div>

      <section className="why">
        <div>
          <h2><LockIcon /> Private by design</h2>
          <p>There is no server code, database, analytics or cookies. The site&apos;s security policy only lets a page load its own files, so your data cannot be sent elsewhere.</p>
        </div>
        <div>
          <h2>Same answers as the studies</h2>
          <p>Each tool uses the calculations of a public study, and automatic tests check that the site gives the same results on the same data.</p>
        </div>
        <div>
          <h2>Honest about limits</h2>
          <p>Each page says what the tool can and cannot tell you. A flag is a reason to look, not proof. <Link href="/about">How each tool works</Link>.</p>
        </div>
      </section>
    </>
  );
}
