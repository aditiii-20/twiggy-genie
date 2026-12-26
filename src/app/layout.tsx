import type { Metadata, Viewport } from "next";
import { Baloo_2, Hanken_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const heading = Baloo_2({ subsets: ["latin", "devanagari"], variable: "--font-heading" });
const body = Hanken_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-body" });

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "Say what you feel like eating. Genie finds it, checks your diet and allergies, and orders only when you say yes.",
};
export const viewport: Viewport = { themeColor: "#f4511e" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable}`}>
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  );
}
