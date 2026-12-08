import type { Metadata, Viewport } from "next";
import "./globals.css";
import Link from "next/link";
import Nav from "@/components/Nav";

export const metadata: Metadata = {
  title: { default: "Energy tools: household use, solar sizing, meter checks", template: "%s · Energy tools" },
  description:
    "Three free tools that run in your browser: spot unusual days in your home's electricity use, size solar and a battery for load-shedding in Pakistan, and check hourly meter data for faults. Your data never leaves your device.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1e1e1c" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <header className="site">
          <div className="wrap">
            <Link className="brand" href="/">Energy tools</Link>
            <Nav />
          </div>
        </header>
        <main>
          <div className="wrap">{children}</div>
        </main>
        <footer className="site">
          <div className="wrap">
            <p>
              Everything is calculated in your browser. Files you open here are not uploaded or stored anywhere.{" "}
              <Link href="/about">How it works, sources and privacy</Link>.
            </p>
            <p>
              Made by Haseeb Ur Rehman, with help from an AI assistant (Claude). Based on three open studies on{" "}
              <a href="https://github.com/HaseeburRehma">GitHub</a>. Free to use; no warranty.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
