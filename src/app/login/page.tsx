"use client";
import Link from "next/link";
import { useState } from "react";
import { api, ErrorNote, Logo } from "@/components/ui";
export default function Login() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function signIn(email: string, password: string) {
    setBusy(true); setError(null);
    try { await api("/api/auth/login", { body: { email, password } }); location.href = "/console"; } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <div className="w-full max-w-sm space-y-5">
        <Link href="/"><Logo /></Link>
        <div><h1 className="text-2xl font-semibold tracking-tight">Sign in to the ops console</h1><p className="text-soft">Test logins for evaluators. Both use the password rescue-demo-2026.</p></div>
        <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void signIn(String(f.get("email")), String(f.get("password"))); }}>
          <label className="label block">Login<select name="email" className="field mt-1"><option value="head@dellivery.demo">head@dellivery.demo (ops head, can edit brand rules)</option><option value="desk@dellivery.demo">desk@dellivery.demo (NDR desk)</option></select></label>
          <label className="label block">Password<input name="password" type="password" autoComplete="current-password" required defaultValue="rescue-demo-2026" className="field mt-1" /></label>
          {error && <ErrorNote>{error}</ErrorNote>}
          <button className="btn btn-primary w-full !py-2" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        </form>
      </div>
    </main>
  );
}
