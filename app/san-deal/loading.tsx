import { DealHubShell } from "@/app/components/deal-hub-shell";
import { DealSchedule, DealSkeleton, DealToolbar } from "./deal-controls";
import s from "./san-deal.module.css";

export default function SanDealLoading() {
  return (
    <div className={s.page}>
      <DealHubShell section="deals" loading>
        <DealSchedule />
        <DealToolbar />
        <div className={s.summaryRow} role="status">Đang tải danh sách deal…</div>
        <DealSkeleton />
      </DealHubShell>
    </div>
  );
}
