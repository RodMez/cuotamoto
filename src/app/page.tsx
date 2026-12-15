import { identity } from "@/server/authz";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { LoadingPanel } from "@/components/admin/ui";
import DashboardClient from "./dashboard-client";

export const metadata = { title: "Cobros" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function Home() {
  const me = await identity();
  if (!me) redirect("/login");
  if (me.rol === "conductor") redirect("/mi-cuenta");
  return (
    <AppShell rol={me.rol} active="/">
      <Suspense fallback={<LoadingPanel label="Cargando cobros…" />}>
        <DashboardClient rol={me.rol} />
      </Suspense>
    </AppShell>
  );
}
