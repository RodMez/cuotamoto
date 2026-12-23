"use client";

import { useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { Brand } from "@/components/brand";
import foto from "@/assets/acceso-moto.webp";

const INVALIDAS = "Credenciales inválidas";

export function rutaSegura(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (/[\r\n]/.test(raw)) return "/";
  try {
    const parsed = new URL(raw, "http://localhost");
    if (parsed.origin !== "http://localhost") return "/";
    const pathname = parsed.pathname;
    if (pathname === "/login" || pathname.startsWith("/login/") || pathname.startsWith("/api/")) {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

export function LoginForm({
  next = "/",
  navegar,
}: {
  next?: string;
  navegar?: (url: string) => void;
}) {
  const [identificador, setIdentificador] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const destino = rutaSegura(next);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (enviando) return;
    setError("");
    setEnviando(true);
    try {
      const res = await signIn("credentials", { identificador, password, redirect: false });
      if (res?.error) {
        setError(INVALIDAS);
        setEnviando(false);
      } else if (res?.ok) {
        if (navegar) navegar(destino);
        else window.location.replace(destino);
      } else {
        setError("No se pudo iniciar sesión. Inténtalo otra vez.");
        setEnviando(false);
      }
    } catch {
      setError("No se pudo conectar. Inténtalo otra vez.");
      setEnviando(false);
    }
  }

  const invalido = error === INVALIDAS;
  return (
    <div className="login-layout">
      <main className="login-main">
        <header><Brand size={44} /></header>
        <div className="login-content">
          <h1 className="view-title">Inicia sesión</h1>
          <p className="mt-2 text-lg text-muted">Alquiler de vehículos y control de cobros.</p>
          <form onSubmit={submit} className="mt-8 space-y-4" aria-busy={enviando}>
            <div className="space-y-1.5">
              <label className="field-label" htmlFor="identificador">Correo o teléfono</label>
              <input
                id="identificador" className="input" name="identificador" autoComplete="username"
                autoCapitalize="none" spellCheck={false} required value={identificador}
                aria-invalid={invalido || undefined} aria-describedby={invalido ? "login-error" : undefined}
                onChange={(e) => { setIdentificador(e.target.value); setError(""); }}
              />
            </div>
            <div className="space-y-1.5">
              <label className="field-label" htmlFor="password">Contraseña</label>
              <div className="relative">
                <input
                  id="password" className="input pr-12" type={visible ? "text" : "password"}
                  name="password" autoComplete="current-password" required value={password}
                  aria-invalid={invalido || undefined} aria-describedby={invalido ? "login-error" : undefined}
                  onChange={(e) => { setPassword(e.target.value); setError(""); }}
                />
                <button
                  className="btn-icon absolute inset-y-0 right-px" type="button"
                  aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
                  onClick={() => setVisible((value) => !value)}
                >
                  {visible ? <EyeOff size={19} aria-hidden /> : <Eye size={19} aria-hidden />}
                </button>
              </div>
            </div>
            {error && <p id="login-error" className="notice notice-error" role="alert">{error}</p>}
            <button className="btn btn-primary !min-h-12 w-full" type="submit" disabled={enviando}>
              {enviando ? "Ingresando…" : "Entrar"}<ArrowRight size={18} aria-hidden />
            </button>
          </form>
        </div>
      </main>
      <div className="login-photo" style={{ "--login-image": `url("${foto.src}")` } as React.CSSProperties} aria-hidden />
    </div>
  );
}
