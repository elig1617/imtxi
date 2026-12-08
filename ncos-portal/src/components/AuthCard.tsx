import { Brand } from "./Brand.tsx";

export function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Brand />
        </div>
        <section className="rounded-xl border border-line bg-white p-8 shadow-sm">
          <h1 className="text-xl font-semibold">{title}</h1>
          <div className="mt-4 space-y-4 text-sm text-ink-soft">{children}</div>
        </section>
        <p className="mt-6 text-center text-xs text-ink-soft">
          Questions about an order? Contact your Northcoast representative.
        </p>
      </div>
    </main>
  );
}
