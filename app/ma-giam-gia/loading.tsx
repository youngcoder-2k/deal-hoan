import { DealHubShell } from "@/app/components/deal-hub-shell";
import { VoucherControls, VoucherSkeleton } from "./voucher-shell";
import s from "./ma-giam-gia.module.css";

export default function MaGiamGiaLoading() {
  return (
    <div className={s.page}>
      <DealHubShell section="vouchers" mainClassName={s.main} loading>
        <VoucherControls />
        <section aria-label="Danh sách mã giảm giá" aria-busy="true">
          <VoucherSkeleton />
        </section>
      </DealHubShell>
    </div>
  );
}
