import type { Metadata } from "next";
import PageHead from "@/components/PageHead";
import MeterTool from "./MeterTool";

export const metadata: Metadata = {
  title: "Meter check: find bad readings",
  description: "Check hourly meter readings for zeros, frozen values, spikes and hours far from normal, with a plain reason for each. Runs in your browser.",
};

export default function Page() {
  return (
    <>
      <PageHead
        title="Find bad readings in meter data"
        lead="Open hourly or finer readings from a building meter. The check finds zeros, frozen values, spikes and hours far from normal, and says in one sentence what each stretch looks like and what to check first."
      />
      <MeterTool />
    </>
  );
}
