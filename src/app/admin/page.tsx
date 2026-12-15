import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { identity } from "@/server/authz";
import AdminClient from "./admin-client";

export const metadata = { title: "Administración" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const me = await identity();
  if (!me) redirect("/login");
  if (me.rol !== "admin") redirect("/");
  return <AppShell rol={me.rol} active="/admin"><AdminClient /></AppShell>;
}
