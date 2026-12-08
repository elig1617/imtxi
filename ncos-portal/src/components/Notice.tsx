/** Result banner for admin actions (?done=, ?warning=, ?error=). React escapes the text. */
export function Notice({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const one = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : null);
  const done = one(sp.done);
  const warning = one(sp.warning);
  const error = one(sp.error);
  return (
    <>
      {error && (
        <p role="alert" className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">{error}</p>
      )}
      {done && (
        <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{done}</p>
      )}
      {warning && (
        <p role="status" className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{warning}</p>
      )}
    </>
  );
}
