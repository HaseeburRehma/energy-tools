import type { Metadata } from "next";
import PageHead from "@/components/PageHead";
import HouseholdTool from "./HouseholdTool";

export const metadata: Metadata = {
  title: "Household: spot unusual days",
  description: "See what each day was expected to use and which days were unusually high or low. Runs in your browser.",
};

export default function Page() {
  return (
    <>
      <PageHead
        title="Spot unusual days at home"
        lead="Open a smart-meter export. For every day you see the use expected from the week before, a normal range that 9 in 10 ordinary days fall inside, and the days that fell outside it."
      />
      <HouseholdTool />
    </>
  );
}
