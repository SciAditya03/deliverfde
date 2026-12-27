import type { Metadata } from "next";
import { Chat } from "@/components/chat";
export const metadata: Metadata = { title: "Delivery chat", robots: { index: false } };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <main className="mx-auto max-w-lg"><Chat id={(await params).id} tall /></main>;
}
