import type { Metadata } from "next";

import "@/app/globals.css";

export const metadata: Metadata = {
  title: "LiqSentry",
  description:
    "Production liquidity health monitor for SoDEX orderbooks, SoSoValue signals, SSI index context, and macro context.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg"
  }
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
