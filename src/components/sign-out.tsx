"use client";

import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";
import { limpiarSyncSesion } from "./session-keep-alive";

export function SignOut() {
  return (
    <button
      className="btn-icon"
      type="button"
      title="Cerrar sesión"
      aria-label="Cerrar sesión"
      onClick={() => {
        limpiarSyncSesion();
        void signOut({ redirectTo: "/login" });
      }}
    >
      <LogOut size={19} aria-hidden />
    </button>
  );
}
