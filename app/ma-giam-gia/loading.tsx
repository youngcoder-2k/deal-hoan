import { VoucherNavigation, VoucherSkeleton } from "./voucher-shell";
import s from "./ma-giam-gia.module.css";

export default function MaGiamGiaLoading() {
  return (
    <div className={s.page} aria-busy="true" aria-label="Đang tải mã giảm giá">
      <header className={s.header}>
        <div className={s.nav}><VoucherNavigation /></div>
      </header>
      <main className={s.main}>
        <div className={s.banner}><h1>Mã giảm giá Shopee</h1></div>
        <div className={s.toolbar} role="status">Đang tải mã giảm giá…</div>
        <VoucherSkeleton />
      </main>
    </div>
  );
}
