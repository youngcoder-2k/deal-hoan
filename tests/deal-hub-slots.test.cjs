const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

const shared = loadTs({})("lib/deals/flash-deals-shared.ts");
const flashDeals = loadTs({})("lib/deals/flash-deals.ts");
const voucherSlots = loadTs({})("lib/deals/voucher-slots.ts");

test("getFlashSlotSchedule selects active Vietnam slot, handles double-day extra slots, and future dates", () => {
  const slots = ["12:00", "15:00", "17:00", "19:00", "21:00"];
  const counts = { "12:00": 12, "15:00": 100, "17:00": 200, "19:00": 300, "21:00": 250 };

  // 20:06 VN on 16/12 = 13:06 UTC -> activeSlot = 19:00, nextSlot = 21:00
  const at2006 = Date.parse("2026-12-16T13:06:00Z");
  const s1 = shared.getFlashSlotSchedule(slots, counts, at2006, true);
  assert.equal(s1.activeSlot, "19:00");
  assert.equal(s1.defaultSelectedSlot, "19:00");
  assert.equal(s1.nextSlot, "21:00");
  assert.equal(s1.todayDate, "16/12");

  // Extra 20:00 double-day slot present in feed -> activeSlot becomes 20:00 at 20:06 VN
  const sExtra = shared.getFlashSlotSchedule(
    [...slots, "20:00"],
    { ...counts, "20:00": 150 },
    at2006,
    true
  );
  assert.equal(sExtra.activeSlot, "20:00");
  assert.equal(sExtra.defaultSelectedSlot, "20:00");
  assert.equal(sExtra.nextSlot, "21:00");

  // 08:30 VN when 00:00/02:00 have 0 deals -> falls forward to nearest upcoming populated slot (09:00)
  const at0830 = Date.parse("2026-12-16T01:30:00Z");
  const sMorning = shared.getFlashSlotSchedule(
    ["00:00", "02:00", "09:00", "12:00"],
    { "00:00": 0, "02:00": 0, "09:00": 400, "12:00": 500 },
    at0830,
    true
  );
  assert.equal(sMorning.activeSlot, "02:00");
  assert.equal(sMorning.defaultSelectedSlot, "09:00");

  // Viewing tomorrow (17/12 with 00:00 & 02:00) -> picks first populated slot 00:00
  const sTomorrow = shared.getFlashSlotSchedule(
    ["00:00", "02:00"],
    { "00:00": 800, "02:00": 900 },
    at2006,
    false
  );
  assert.equal(sTomorrow.defaultSelectedSlot, "00:00");
});

test("filterAndPaginateFlashDeals resolves slot='auto' to active Vietnam slot and preserves slot='all'", () => {
  const sampleRaw = [
    { id: 0, title: "Deal 09h cũ", price: 1000, original_price: 20000, amount: 50, sale_date: "16/12", sale_slot: "09:00", shopid: 1, itemid: 10 },
    { id: 1, title: "Deal 17h", price: 1000, original_price: 20000, amount: 50, sale_date: "16/12", sale_slot: "17:00", shopid: 1, itemid: 11 },
    { id: 2, title: "Deal 19h A", price: 1000, original_price: 20000, amount: 50, sale_date: "16/12", sale_slot: "19:00", shopid: 1, itemid: 12 },
    { id: 3, title: "Deal 19h B", price: 9000, original_price: 30000, amount: 50, sale_date: "16/12", sale_slot: "19:00", shopid: 1, itemid: 13 },
    { id: 4, title: "Deal 21h", price: 1000, original_price: 20000, amount: 50, sale_date: "16/12", sale_slot: "21:00", shopid: 1, itemid: 14 },
    { id: 5, title: "Deal mai 00h", price: 1000, original_price: 20000, amount: 50, sale_date: "17/12", sale_slot: "00:00", shopid: 1, itemid: 15 },
  ];
  const deals = sampleRaw.map(flashDeals.normalizeFlashDealItem).filter(Boolean);
  const at2006 = Date.parse("2026-12-16T13:06:00Z");

  const autoRes = flashDeals.filterAndPaginateFlashDeals(deals, { date: "today", slot: "auto", nowMs: at2006 });
  assert.equal(autoRes.activeDate, "16/12");
  assert.equal(autoRes.resolvedSlot, "19:00");
  assert.deepEqual([...autoRes.availableSlots], ["17:00", "19:00", "21:00"]);
  assert.equal(autoRes.total, 2);
  assert.ok(autoRes.items.every((x) => x.saleSlot === "19:00"));

  // "all" on today keeps ONLY [prev, current, upcoming] (drops expired 09:00 deal!)
  const allRes = flashDeals.filterAndPaginateFlashDeals(deals, { date: "today", slot: "all", nowMs: at2006 });
  assert.equal(allRes.resolvedSlot, "all");
  assert.deepEqual([...allRes.availableSlots], ["17:00", "19:00", "21:00"]);
  assert.equal(allRes.total, 4);
  assert.equal(allRes.totalForDate, 4);
  assert.ok(allRes.items.every((x) => x.saleSlot !== "09:00"));

  const tomorrowAuto = flashDeals.filterAndPaginateFlashDeals(deals, { date: "17/12", slot: "auto", nowMs: at2006 });
  assert.equal(tomorrowAuto.activeDate, "17/12");
  assert.equal(tomorrowAuto.resolvedSlot, "00:00");
  assert.equal(tomorrowAuto.total, 1);
});

test("inferVoucherSlot and buildVoucherSlotTimeline group real Shopee alerts into exact VN slots", () => {
  const posts = [
    { id: "p1", category: "back", title: "Back Mã SSCBD16113 Giảm 25%", body: "", codes: [], usedPercent: 95, links: [], imageUrl: null, postedAt: "2026-12-16T13:03:00Z", syncedAt: "2026-12-16T13:03:05Z", sourceChannel: "longhousee", messageId: 10 },
    { id: "p2", category: "back", title: "Ưu đãi Shopee mới", body: "", codes: [], usedPercent: null, links: [], imageUrl: null, postedAt: "2026-12-16T12:54:00Z", syncedAt: "2026-12-16T12:54:05Z", sourceChannel: "longhousee", messageId: 9 },
    { id: "p3", category: "voucher", title: "📣SHOPEE 20H", body: "", codes: [], usedPercent: null, links: [], imageUrl: null, postedAt: "2026-12-16T12:36:00Z", syncedAt: "2026-12-16T12:36:05Z", sourceChannel: "longhousee", messageId: 8 },
    { id: "p4", category: "back", title: "Back Mã 19h", body: "", codes: [], usedPercent: 90, links: [], imageUrl: null, postedAt: "2026-12-16T12:03:00Z", syncedAt: "2026-12-16T12:03:05Z", sourceChannel: "longhousee", messageId: 7 },
    { id: "p5", category: "back", title: "Back Mã 18h", body: "", codes: [], usedPercent: 92, links: [], imageUrl: null, postedAt: "2026-12-16T11:02:00Z", syncedAt: "2026-12-16T11:02:05Z", sourceChannel: "longhousee", messageId: 6 },
  ];

  // Explicit 20H heads-up posted at 19:36 VN -> 20:00
  assert.deepEqual({ ...voucherSlots.inferVoucherSlot(posts[2]) }, { date: "16/12", slot: "20:00" });
  // Pre-drop alert at 19:54 VN -> 20:00
  assert.deepEqual({ ...voucherSlots.inferVoucherSlot(posts[1]) }, { date: "16/12", slot: "20:00" });
  // Live 20:03 VN alert -> 20:00
  assert.deepEqual({ ...voucherSlots.inferVoucherSlot(posts[0]) }, { date: "16/12", slot: "20:00" });
  // Live 19:03 VN alert -> 19:00
  assert.deepEqual({ ...voucherSlots.inferVoucherSlot(posts[3]) }, { date: "16/12", slot: "19:00" });

  // Late-night 23:50 VN alert for 0H -> tomorrow 17/12 00:00
  assert.deepEqual(
    {
      ...voucherSlots.inferVoucherSlot({
        title: "SHOPEE 0H LÊN MÃ",
        postedAt: "2026-12-16T16:50:00Z",
      }),
    },
    { date: "17/12", slot: "00:00" }
  );

  // At 20:06 VN -> keeps ONLY [prev 19:00, current 20:00, next 21:00], dropping expired 18:00
  const at2006 = Date.parse("2026-12-16T13:06:00Z");
  const tl = voucherSlots.buildVoucherSlotTimeline(posts, at2006, "auto");
  assert.equal(tl.schedule.activeSlot, "20:00");
  assert.equal(tl.schedule.nextSlot, "21:00");
  assert.equal(tl.resolvedSlot, "20:00");
  assert.deepEqual([...tl.visibleSlots], ["19:00", "20:00", "21:00"]);
  assert.equal(tl.slotCounts["20:00"], 3);
  assert.equal(tl.slotCounts["19:00"], 1);
  assert.equal(tl.filteredItems.length, 3);

  // "all" shows ONLY items in [19:00, 20:00, 21:00] (4 items, excluding expired 18:00)
  const tlAll = voucherSlots.buildVoucherSlotTimeline(posts, at2006, "all");
  assert.equal(tlAll.todayTotal, 4);
  assert.equal(tlAll.filteredItems.length, 4);
  assert.ok(tlAll.filteredItems.every((p) => p.id !== "p5"));
});
