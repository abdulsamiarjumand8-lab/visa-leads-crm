import type { Metadata } from "next";
import "@fontsource-variable/inter"; // Inter font, served from this app (no outside font service)
import "./globals.css";

export const metadata: Metadata = {
  title: "Visa Leads CRM",
  description: "Lead management for WhatsApp, Instagram and Facebook",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
