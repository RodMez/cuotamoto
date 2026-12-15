import { redirect } from "next/navigation";
import { identity } from "@/server/authz";
import { CajaClient } from "./caja-client";
import { AppShell } from "@/components/app-shell";

export const metadata = { title: "Caja" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function CajaPage() {
  const me = await identity();
  if (!me) redirect("/login");
  if (me.rol === "conductor") redirect("/mi-cuenta");
  if (me.rol !== "admin" && me.rol !== "cobrador") redirect("/");
  return <AppShell rol={me.rol} active="/caja"><CajaClient esAdmin={me.rol === "admin"} /></AppShell>;
}
