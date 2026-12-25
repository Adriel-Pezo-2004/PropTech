import type { Metadata } from "next";
import { AuditCenter } from "@/components/audit/audit-center";

export const metadata: Metadata = { title: "Audit" };

export default function AuditPage() {
  return <AuditCenter />;
}
