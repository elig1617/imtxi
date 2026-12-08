import type { Metadata } from "next";
import "./globals.css";
import { demoFlagOn } from "@/lib/demo.ts";

export const metadata: Metadata = {
  title: { default: "Customer Portal · Northcoast Orthopedic Sales", template: "%s · NCOS Customer Portal" },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">
        {demoFlagOn() && (
          <div role="note" className="bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-950">
            Review copy: sample data only. No real orders are shown.
          </div>
        )}
        {children}
      </body>
    </html>
  );
}
