import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth.ts";

export default async function Home() {
  redirect((await getViewer()) ? "/orders" : "/login");
}
