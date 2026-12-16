"use client";
import { PageHeader } from "@/components/ui/ui";
import { RangePicker, ReportBody, useReport } from "@/components/reports/ActivityReport";

export default function MyHistory() {
  const r = useReport("/api/me/summary");
  return <>
    <PageHeader title="My activity" subtitle="Your active, idle and break time, and every sign-in." actions={<RangePicker r={r} />} />
    <ReportBody r={r} self />
  </>;
}
