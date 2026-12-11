import { DealHubShell } from "@/app/components/deal-hub-shell";
import { DealSchedule, DealSkeleton, DealToolbar } from "./deal-controls";
import s from "./san-deal.module.css";

export default function SanDealLoading() {
  return (
    <div className={s.page}>
      <DealHubShell section="deals" mainClassName={s.main} loading>
        <DealSchedule />
        <DealToolbar />
        <DealSkeleton />
      </DealHubShell>
    </div>
  );
}
