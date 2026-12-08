import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/components/admin.tsx";
import { OrderDetail } from "@/components/OrderDetail.tsx";
import { viewerForAccount } from "@/lib/admin.ts";
import { logEvent } from "@/lib/auth.ts";
import { getOrder } from "@/lib/data.ts";

export const metadata: Metadata = { title: "Order" };

export default async function AdminOrderPage(props: PageProps<"/admin/accounts/[id]/orders/[orderId]">) {
  const admin = await requireAdmin();
  const { id, orderId } = await props.params;
  const viewer = await viewerForAccount(admin, id);
  // getOrder with a one-account viewer: 404 if the order is not on this account.
  const data = viewer ? await getOrder(viewer, orderId) : null;
  if (!viewer || !data) notFound();
  await logEvent("admin_view_order", admin.email, data.order.id, id);
  const back = `/admin/accounts/${id}`;
  return (
    <>
      <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-amber-800">
        Customer view · <Link href={back} className="text-brand">{viewer.accounts[0]?.name ?? "Account"}</Link>
      </p>
      <OrderDetail data={data} backHref={back} />
    </>
  );
}
