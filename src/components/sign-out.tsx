"use client";

import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";

export function SignOut() {
  return (
    <button
      className="btn-icon"
      type="button"
      title="Cerrar sesión"
      aria-label="Cerrar sesión"
      onClick={() => void signOut({ redirectTo: "/login" })}
    >
      <LogOut size={19} aria-hidden />
    </button>
  );
}
