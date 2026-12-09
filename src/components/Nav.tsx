"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GaugeIcon, HouseIcon, InfoIcon, SunIcon } from "./Icons";

const LINKS = [
  ["/household", "Household", HouseIcon],
  ["/solar", "Solar + battery", SunIcon],
  ["/meter", "Meter check", GaugeIcon],
  ["/about", "About", InfoIcon],
] as const;

/** Tabs in the header on wide screens; a bottom tab bar on phones (see .tabbar in globals.css). */
export default function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Tools" className="tabbar">
      {LINKS.map(([href, label, Icon]) => (
        <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
          <Icon /><span>{label}</span>
        </Link>
      ))}
    </nav>
  );
}
