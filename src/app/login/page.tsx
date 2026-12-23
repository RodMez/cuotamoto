import { redirect } from "next/navigation";
import { identity } from "@/server/authz";
import { LoginForm, rutaSegura } from "./login-form";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const next = rutaSegura(rawNext);
  const me = await identity();
  if (me) {
    redirect(me.rol === "conductor" ? "/mi-cuenta" : next);
  }
  return <LoginForm next={next} />;
}
