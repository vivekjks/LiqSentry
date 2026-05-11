import type { Metadata } from "next";

import "@/app/globals.css";

export const metadata: Metadata = {
  title: "LiqSentry",
  description:
    "Real-time liquidity health monitor for SoDEX on-chain assets powered by SoSoValue."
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
