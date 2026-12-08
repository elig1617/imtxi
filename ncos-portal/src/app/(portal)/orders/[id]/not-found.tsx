import Link from "next/link";

export default function OrderNotFound() {
  return (
    <div className="rounded-xl border border-line bg-white p-10 text-center shadow-sm">
      <h1 className="text-xl font-semibold">Order not found</h1>
      <p className="mt-2 text-sm text-ink-soft">We could not find that order on your account.</p>
      <Link href="/orders" className="mt-4 inline-block font-medium text-brand">Back to orders</Link>
    </div>
  );
}
