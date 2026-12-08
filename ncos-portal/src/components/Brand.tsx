export function Brand({ small = false }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden
        className={`grid place-items-center rounded-md bg-brand font-semibold text-white ${small ? "h-8 w-8 text-xs" : "h-10 w-10 text-sm"}`}
      >
        NC
      </span>
      <span className="leading-tight">
        <span className={`block font-semibold text-ink ${small ? "text-sm" : "text-base"}`}>Northcoast Orthopedic Sales</span>
        <span className="block text-xs text-ink-soft">Customer Portal</span>
      </span>
    </div>
  );
}
