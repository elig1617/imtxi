import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OrderList, parseOrderParams } from "@/components/OrderList.tsx";
import { getViewer, logEvent } from "@/lib/auth.ts";
import { listOrders } from "@/lib/data.ts";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage(props: PageProps<"/orders">) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const { q, filter, page } = parseOrderParams(await props.searchParams);
  const result = await listOrders(viewer, { q, filter, page });
  await logEvent("view_list", viewer.email);
  return (
    <OrderList result={result} q={q} filter={filter} accounts={viewer.accounts} listPath="/orders" orderPath="/orders/" />
  );
}
