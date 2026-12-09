import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About, sources and privacy",
  description: "How the three energy tools work, where their data comes from, and why your files never leave your device.",
};

const H = "https://github.com/HaseeburRehma/household-energy-forecast/tree/99866df23e8604102bd8e6e0b8b9ff59ad9c9a1e";
const S = "https://github.com/HaseeburRehma/solar-battery-sizing/tree/858cb9a85b52dc4cedbc4c74e5cf518d220c372d";
const M = "https://github.com/HaseeburRehma/meter-data-quality/tree/523c8364b05c9f0a7f1c203903ebb892c183b7d7";

export default function About() {
  return (
    <>
      <h1>About, sources and privacy</h1>
      <h2>Your data stays on your device</h2>
      <p>
        When you open a file, your browser reads it and does every calculation itself. There is no server code and no
        database behind this site, and no analytics or cookies. The site&apos;s security policy only lets the page
        talk to this site itself, and only to load its own example data, so a file you open cannot be sent elsewhere.
        Close the tab and it is gone.
      </p>
      <p>
        The solar tool remembers what you typed in this browser&apos;s own storage, so a reload does not lose it.
        It never leaves the device, and &quot;Reset to example values&quot; removes it. The household and meter
        tools keep nothing.
      </p>
      <h2>Where the methods come from</h2>
      <p>Each tool is a port of a public study. Automatic tests check that the website gives the same answers as the study&apos;s Python code on the same data.</p>
      <ul>
        <li><b>Household:</b> <a href={H}>household-energy-forecast</a>. Expected use = average of the previous 7 days; the range is learned from your own earlier errors (split-conformal, 90%). Tested: same expected values and the same average errors (4.36 and 5.91 kWh a day) as the study on its 291 test days.</li>
        <li><b>Solar + battery:</b> <a href={S}>solar-battery-sizing</a>. Hour-by-hour solar, battery and IESCO tariff model. Tested: the same outage cover, bills and prices as the study for every option, on four schedules and two weather years, and on a grid of 9 sizes.</li>
        <li><b>Meter check:</b> <a href={M}>meter-data-quality</a>. Tested: the four rules flag exactly the same hours as the study on three real meters. The &quot;far from expected&quot; check differs from the study on purpose (previous 8 weeks instead of a fixed year), as the tool page explains.</li>
      </ul>
      <h2>Data and licences</h2>
      <ul>
        <li>Example home: UCI Machine Learning Repository, &quot;Individual household electric power consumption&quot; (Hebrail &amp; Berard), CC BY 4.0.</li>
        <li>Example meters: Building Data Genome 2 (Miller et al., 2020, <i>Scientific Data</i>), CC BY 4.0.</li>
        <li>Solar output: PVGIS © European Union, 2001–2026 (European Commission, Joint Research Centre), ERA5 weather.</li>
        <li>Load-shedding schedule: IESCO, Rawalpindi City &amp; Cantt, November 2026 (iesco.com.pk). Tariff: S.R.O. 279(I)/2026.</li>
        <li>Price in the household example: Eurostat (nrg_pc_204), France, 2010.</li>
      </ul>
      <h2>Limits</h2>
      <p>
        These are decision aids, not advice. Flags are reasons to look, not proof of a fault. Solar results depend on
        prices and tariffs that change; get a real quote before buying. The Urdu text on the solar tool is a first
        draft; where it differs from the English, the English is correct.
      </p>
      <h2>Who made this</h2>
      <p>
        Haseeb Ur Rehman, with help from an AI assistant (Claude) for code and writing. The site&apos;s own code is open source (MIT licence).
      </p>
    </>
  );
}
