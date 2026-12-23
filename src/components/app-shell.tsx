import type { ReactNode } from "react";
import Link from "next/link";
import { CircleUserRound, ClipboardList, LayoutDashboard, ReceiptText, Wallet } from "lucide-react";
import type { Role } from "@/server/db/schema";
import { Brand } from "./brand";
import { SessionKeepAlive } from "./session-keep-alive";
import { SignOut } from "./sign-out";

const routes = [
  { href: "/", label: "Cobros", Icon: ReceiptText, roles: ["admin", "cobrador", "viewer"] },
  { href: "/pendientes", label: "Pendientes", Icon: ClipboardList, roles: ["admin", "cobrador", "viewer"] },
  { href: "/caja", label: "Caja", Icon: Wallet, roles: ["admin", "cobrador"] },
  { href: "/admin", label: "Admin", Icon: LayoutDashboard, roles: ["admin"] },
  { href: "/mi-cuenta", label: "Mi cuenta", Icon: CircleUserRound, roles: ["conductor"] },
] as const;

const roles: Record<Role, string> = {
  admin: "Administrador",
  cobrador: "Cobrador",
  conductor: "Conductor",
  viewer: "Consulta",
};

export function AppShell({ rol, active, children }: {
  rol: Role;
  active: (typeof routes)[number]["href"];
  children: ReactNode;
}) {
  const links = routes.filter((route) => route.roles.some((role) => role === rol));
  const single = links.length === 1 ? true : undefined;
  return (
    <div className="app-shell" data-single={single}>
      <SessionKeepAlive />
      <a className="skip-link btn btn-primary" href="#contenido">Ir al contenido</a>
      <div className="app-rail">
        <Link href={rol === "conductor" ? "/mi-cuenta" : "/"} aria-label="Inicio de Rodavía">
          <Brand />
        </Link>
        <nav className="app-nav" aria-label="Navegación principal" data-single={single}>
          {links.map(({ href, label, Icon }) => (
            <Link key={href} href={href} aria-current={href === active ? "page" : undefined}>
              <Icon size={20} aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
        <div className="app-account">
          <span className="account-role"><CircleUserRound size={19} aria-hidden />{roles[rol]}</span>
          <SignOut />
        </div>
      </div>
      <main id="contenido" className="app-main" tabIndex={-1}>{children}</main>
    </div>
  );
}
