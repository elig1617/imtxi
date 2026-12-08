import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { OrderDetail } from "@/components/OrderDetail.tsx";
import { getViewer, logEvent } from "@/lib/auth.ts";
import { getOrder } from "@/lib/data.ts";

export const metadata: Metadata = { title: "Order" };

export default async function OrderPage(props: PageProps<"/orders/[id]">) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const { id } = await props.params;
  const data = await getOrder(viewer, id);
  if (!data) {
    // Same response for "does not exist" and "not yours".
    await logEvent("denied", viewer.email, id.slice(0, 64));
    notFound();
  }
  await logEvent("view_order", viewer.email, data.order.id);
  return <OrderDetail data={data} backHref="/orders" />;
}
