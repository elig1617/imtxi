import { redirect } from "next/navigation";
import { getAdmin, getViewer } from "@/lib/auth.ts";

export default async function Home() {
  if (await getAdmin()) redirect("/admin");
  redirect((await getViewer()) ? "/orders" : "/login");
}
