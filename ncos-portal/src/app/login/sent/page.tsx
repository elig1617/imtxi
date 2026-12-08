import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/AuthCard.tsx";

export const metadata: Metadata = { title: "Check your email" };

export default function SentPage() {
  return (
    <AuthCard title="Check your email">
      <p>
        If that address has portal access, a sign-in link is on its way. It works once and expires in 15 minutes.
      </p>
      <p>
        Nothing arrived after a few minutes? Check your spam folder, then ask your Northcoast representative to
        confirm your address is set up for the portal.
      </p>
      <p>
        <Link href="/login" className="font-medium text-brand underline">
          Use a different email
        </Link>
      </p>
    </AuthCard>
  );
}
