import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { ConsoleShell } from "@/components/shell";
export const metadata: Metadata = { title: "Ops console" };
export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  return <ConsoleShell user={user}>{children}</ConsoleShell>;
}
