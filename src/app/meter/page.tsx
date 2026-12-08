import type { Metadata } from "next";
import MeterTool from "./MeterTool";

export const metadata: Metadata = {
  title: "Meter check: find bad readings",
  description: "Check hourly meter readings for zeros, frozen values, spikes and hours far from normal, with a plain reason for each. Runs in your browser.",
};

export default function Page() {
  return (
    <>
      <h1>Meter check: find bad readings</h1>
      <p className="lead">
        Open hourly (or finer) readings from one electricity meter. The check finds negative readings, runs of zeros,
        frozen values, one-hour spikes and stretches far from what the building usually uses, and says in plain words
        what each one is and what to check first.
      </p>
      <MeterTool />
    </>
  );
}
