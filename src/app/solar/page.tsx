import type { Metadata } from "next";
import SolarTool from "./SolarTool";

export const metadata: Metadata = {
  title: "Solar + battery for load-shedding",
  description: "Compare a UPS, solar, and solar with a battery on your feeder's load-shedding schedule in Pakistan: bill, outage cover and payback. English and Urdu. Runs in your browser.",
};

export default function Page() {
  return <SolarTool />;
}
