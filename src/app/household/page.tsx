import type { Metadata } from "next";
import HouseholdTool from "./HouseholdTool";

export const metadata: Metadata = {
  title: "Household: spot unusual days",
  description: "See what each day was expected to use and which days were unusually high or low. Runs in your browser.",
};

export default function Page() {
  return (
    <>
      <h1>Household: spot unusual days</h1>
      <p className="lead">
        Open a smart-meter export with dates and readings. For every day you get the use that was expected from
        the week before, a range that 9 in 10 normal days fall inside, and the days that fell outside it.
      </p>
      <HouseholdTool />
    </>
  );
}
