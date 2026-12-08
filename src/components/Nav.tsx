"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/household", "Household"],
  ["/solar", "Solar + battery"],
  ["/meter", "Meter check"],
  ["/about", "About"],
] as const;

export default function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Tools">
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
