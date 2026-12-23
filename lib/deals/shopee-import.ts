import { parseUserIdFromSubId } from "./affiliate";
import { DEFAULT_BOOSTER_SETTINGS } from "./cashback-booster-types";
import { formatVnDateShort } from "./shopee-payout";

export interface ParsedShopeeOrder {
  orderId: string;
  platform?: "Shopee" | "ShopeeFood";
  subId: string;
  userId?: string | null;
  productName: string;
  orderValue: number;
  commissionAmount: number;
  netCommission?: number;
  cashbackAmount: number;
  status: "pending" | "completed" | "rejected";
  orderedAt: string;
  completedAt?: string;
  rawStatus: string;
  rawCommissionStatus?: string;
  note?: string;
}

export interface ParseReportResult {
  totalRows: number;
  validOrders: ParsedShopeeOrder[];
  unmatchedOrders: ParsedShopeeOrder[];
  totalCommission: number;
  totalNetCommission: number;
  totalCashback: number;
  headersDetected: Record<string, string>;
  warnings: string[];
}

/**
 * Identifies synthetic demo/test orders so real Shopee products containing
 * substrings like "test" (e.g. "mẫu test", "que test") are never accidentally hidden.
 */
export function isSyntheticTestOrder(order: {
  orderId?: unknown;
  order_id?: unknown;
  productName?: unknown;
  product_name?: unknown;
  note?: unknown;
}): boolean {
  const id = String(order.orderId ?? order.order_id ?? "").trim();
  const name = String(order.productName ?? order.product_name ?? "").trim().toLowerCase();
  const note = String(order.note ?? "").trim().toLowerCase();
  if (!id || id.startsWith("SP_") || id.startsWith("TT_") || id.startsWith("TEST_")) return true;
  if (name === "đơn hàng thử nghiệm dealhoàn" || name === "sản phẩm test") return true;
  if (note === "đơn test do admin tạo") return true;
  return false;
}

/**
 * Parses numeric currency strings from Shopee CSV/API (e.g. "250.000", "250,000", "250000 ₫", "747.375", "41.698,00").
 *
 * CRITICAL: Official Shopee Vietnam CSV exports plain English decimals without thousands separators
 * (e.g. orderValue="29895", commission="747.375", "12793.48"). When `dotIsDecimal` is true, a dot
 * followed by 3 digits ("747.375") is ALWAYS parsed as a decimal fraction (747đ), NEVER as a
 * Vietnamese thousands separator (747,375đ = 1,000x inflation!).
 */
export function parseShopeeMoney(
  raw: unknown,
  options?: { dotIsDecimal?: boolean }
): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  if (!raw) return 0;
  let str = String(raw).trim();
  // Strip currency symbols and letters
  str = str.replace(/[₫đVNDvndUSD$]/g, "").trim();
  if (!str) return 0;

  // If format is English comma thousands with optional dot decimal: 250,000 or 1,250,000 or 41,698.00
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(str)) {
    str = str.replace(/,/g, "");
    return Math.max(0, Math.round(parseFloat(str) || 0));
  }

  // If format is Vietnamese dot thousands with explicit comma decimal (unambiguous): 41.698,00 or 1.250.000,5
  if (/^[1-9]\d{0,2}(\.\d{3})+,\d+$/.test(str)) {
    str = str.replace(/\./g, "").replace(",", ".");
    return Math.max(0, Math.round(parseFloat(str) || 0));
  }

  // If format is multi-group Vietnamese dot thousands (2+ dot groups, unambiguous): 1.250.000
  if (/^[1-9]\d{0,2}(\.\d{3}){2,}$/.test(str)) {
    str = str.replace(/\./g, "");
    return Math.max(0, Math.round(parseFloat(str) || 0));
  }

  // Single-dot 3-digit format (e.g. "250.000" vs "747.375"):
  // Only treat as Vietnamese thousands separator when NOT in dot-decimal mode AND leading digit is 1-9 (never "0.375")
  if (!options?.dotIsDecimal && /^[1-9]\d{0,2}\.\d{3}$/.test(str)) {
    str = str.replace(/\./g, "");
    return Math.max(0, Math.round(parseFloat(str) || 0));
  }

  // Plain integer with comma decimal (e.g. "41698,00" or "41698,0000" or "0,00")
  if (/^\d+,\d+$/.test(str)) {
    str = str.replace(",", ".");
    return Math.max(0, Math.round(parseFloat(str) || 0));
  }

  // Otherwise clean all non-digits except dot (dot is decimal point: "747.375" -> 747, "12793.48" -> 12793)
  const clean = str.replace(/[^\d.]/g, "");
  const num = parseFloat(clean);
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : 0;
}

/**
 * Detects whether a CSV report uses standard English dot-decimal numbers (like official Shopee Vietnam
 * exports: "29895", "12793.48", "747.375") versus Vietnamese dot-thousands formatting ("490.566", "41.698,00").
 */
function detectCsvDotIsDecimal(
  rows: string[][],
  headerRowIndex: number,
  moneyColIndices: number[]
): boolean {
  if (moneyColIndices.length === 0) return false;
  let hasExplicitDotDecimal = false;
  let hasPlainLargeInt = false;
  let hasExplicitVnLocale = false;

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length === 0) continue;
    for (const colIdx of moneyColIndices) {
      const raw = row[colIdx];
      if (!raw) continue;
      const str = String(raw).replace(/[₫đVNDvndUSD$\s]/g, "").trim();
      if (!str || str === "0") continue;

      if (
        /^[1-9]\d{0,2}(\.\d{3})+,\d+$/.test(str) ||
        /^[1-9]\d{0,2}(\.\d{3}){2,}$/.test(str) ||
        /^\d+,\d+$/.test(str)
      ) {
        hasExplicitVnLocale = true;
      } else if (
        /^\d+\.\d{1,2}$/.test(str) ||
        /^\d{4,}\.\d+$/.test(str) ||
        /^\d+\.\d{4,}$/.test(str) ||
        /^0\.\d+$/.test(str)
      ) {
        hasExplicitDotDecimal = true;
      } else if (/^[1-9]\d{3,}$/.test(str)) {
        // 4+ digit plain integers without dot separators (e.g. "29895", "40600") indicate non-VN-thousands export
        hasPlainLargeInt = true;
      }
    }
  }

  if (hasExplicitVnLocale && !hasExplicitDotDecimal) return false;
  return hasExplicitDotDecimal || hasPlainLargeInt;
}

/**
 * Parses raw CSV / TSV text into string matrix handling quoted tokens with commas and newlines
 */
export function parseCsvRows(text: string): string[][] {
  const normalized = text.replace(/^\uFEFF/, "");
  const nonEmptyLines = normalized.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (nonEmptyLines.length === 0) return [];

  // Detect delimiter from first header-like line
  const sampleLine = nonEmptyLines.slice(0, 5).find((l) => l.includes("\t") || l.includes(";") || l.includes(",")) || nonEmptyLines[0];
  let delimiter = ",";
  if (sampleLine.includes("\t")) {
    delimiter = "\t";
  } else if (sampleLine.includes(";") && !sampleLine.includes(",")) {
    delimiter = ";";
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let currentToken = "";
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const char = normalized[i];
    if (char === '"') {
      if (inQuotes && normalized[i + 1] === '"') {
        currentToken += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      row.push(currentToken.trim());
      currentToken = "";
    } else if ((char === "\r" || char === "\n") && !inQuotes) {
      if (char === "\r" && normalized[i + 1] === "\n") i++;
      row.push(currentToken.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      currentToken = "";
    } else {
      currentToken += char;
    }
  }

  row.push(currentToken.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  return rows;
}

/**
 * Parses dates from Shopee CSV formats (DD-MM-YYYY, YYYY-MM-DD, ISO, etc.)
 * Shopee Vietnam CSV timestamps do not include timezone suffixes and are in Vietnam time (+07:00).
 * Normalize naive timestamps to +07:00 so Vercel UTC servers and PostgreSQL store the exact VN time.
 */
export function parseShopeeDate(val: unknown): Date | null {
  if (!val) return null;
  const str = String(val).trim();
  if (!str) return null;

  const hasExplicitTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(str);
  const pad2 = (n: number) => String(n).padStart(2, "0");

  // DD-MM-YYYY or DD/MM/YYYY with optional time
  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);
    const hour = dmyMatch[4] ? parseInt(dmyMatch[4], 10) : 0;
    const minute = dmyMatch[5] ? parseInt(dmyMatch[5], 10) : 0;
    const second = dmyMatch[6] ? parseInt(dmyMatch[6], 10) : 0;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const iso = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}+07:00`;
      const d = new Date(iso);
      if (!isNaN(d.getTime())) return d;
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD without timezone
  const ymdMatch = !hasExplicitTz
    ? str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/)
    : null;
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10);
    const day = parseInt(ymdMatch[3], 10);
    const hour = ymdMatch[4] ? parseInt(ymdMatch[4], 10) : 0;
    const minute = ymdMatch[5] ? parseInt(ymdMatch[5], 10) : 0;
    const second = ymdMatch[6] ? parseInt(ymdMatch[6], 10) : 0;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const iso = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}+07:00`;
      const d = new Date(iso);
      if (!isNaN(d.getTime())) return d;
    }
  }

  // Standard Date parse (supports ISO strings with explicit timezone)
  const d = new Date(str);
  if (!isNaN(d.getTime())) return d;
  return null;
}

/**
 * Automatically parses a Shopee Affiliate Conversion Report (CSV, TSV, or plain text)
 */
export function parseShopeeConversionReport(
  csvContent: string,
  options?: { safetyMarginPercent?: number; userCashbackPercent?: number }
): ParseReportResult {
  const trimmedInput = String(csvContent || "").replace(/^\uFEFF/, "").trim();
  if (trimmedInput.startsWith("{") || trimmedInput.startsWith("[")) {
    try {
      const parsedJson = JSON.parse(trimmedInput);
      return parseShopeeApiReport(parsedJson, options);
    } catch {
      // Fall through to CSV parser if it wasn't valid JSON
    }
  }

  const warnings: string[] = [];
  const rows = parseCsvRows(csvContent);

  if (rows.length < 2) {
    return {
      totalRows: 0,
      validOrders: [],
      unmatchedOrders: [],
      totalCommission: 0,
      totalNetCommission: 0,
      totalCashback: 0,
      headersDetected: {},
      warnings: ["File rỗng hoặc không có dữ liệu hàng."],
    };
  }

  // Locate the header row by searching for order / sub / commission keywords
  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const rowStr = rows[i].map((c) => c.toLowerCase()).join(" ");
    if (
      (rowStr.includes("order") || rowStr.includes("checkout") || rowStr.includes("đơn") || rowStr.includes("giao dịch")) &&
      (rowStr.includes("sub") || rowStr.includes("utm_content") || rowStr.includes("hoa hồng") || rowStr.includes("commission") || rowStr.includes("giá") || rowStr.includes("actual_amount"))
    ) {
      headerRowIndex = i;
      break;
    }
  }

  if (headerRowIndex === -1) {
    headerRowIndex = 0; // Default to first row
  }

  const headers = rows[headerRowIndex].map((h) => h.toLowerCase().trim());
  const headerMap: Record<string, number> = {};
  const subIdColumns: number[] = [];
  const fallbackUserColumns: number[] = [];
  const orderTypeColumns: number[] = [];

  const isDedicatedFoodReport =
    headers.some((h) => /shopeefood|nowfood|affiliate_food/i.test(h)) ||
    (headers.some((h) =>
      h.includes("tên quán") ||
      h.includes("tên nhà hàng") ||
      h.includes("restaurant name") ||
      h.includes("merchant name")
    ) &&
      !headers.some((h) => h.includes("tên sản phẩm") || h.includes("item name") || h.includes("product name")));

  headers.forEach((h, idx) => {
    // Order ID (ShopeeFood always leaves order_sn blank and identifies orders by checkout_id)
    if (
      h.includes("order id") ||
      h.includes("order_id") ||
      h.includes("mã đơn") ||
      h.includes("id đơn hàng") ||
      h.includes("id đơn shopeefood") ||
      h.includes("order_sn") ||
      h.includes("order sn") ||
      h.includes("ordersn") ||
      h.includes("mã giao dịch")
    ) {
      if (!("orderId" in headerMap)) headerMap.orderId = idx;
    }
    if (h.includes("checkout_id") || h.includes("checkout id") || h.includes("id thanh toán")) {
      if (!("checkoutId" in headerMap)) headerMap.checkoutId = idx;
    }

    // Order Type / Service / Channel / Tenant (để nhận diện đơn ShopeeFood trong báo cáo chuyển đổi)
    if (
      h.includes("loại đơn") ||
      h.includes("order type") ||
      h.includes("dịch vụ") ||
      h.includes("service") ||
      h.includes("kênh") ||
      h.includes("channel") ||
      h.includes("loại chuyển đổi") ||
      h.includes("conversion type") ||
      h.includes("utm_medium") ||
      h.includes("nền tảng") ||
      h === "platform" ||
      h === "source" ||
      h === "nguồn" ||
      h === "tenant"
    ) {
      orderTypeColumns.push(idx);
      if (!("orderType" in headerMap)) headerMap.orderType = idx;
    }

    // Sub ID (thu thập tất cả cột Sub_id1..5 / id phụ / utm_content; tránh lấy nhầm cột User Type / New User)
    if (
      h.includes("sub_id") ||
      h.includes("sub id") ||
      h.includes("sub-id") ||
      h.includes("subid") ||
      h === "utm_content" ||
      h.includes("utm_content") ||
      /\bsub\s*[1-5]\b/.test(h) ||
      h.includes("id phụ")
    ) {
      subIdColumns.push(idx);
      if (!("subId" in headerMap)) headerMap.subId = idx;
    } else if (
      h === "user" ||
      h.includes("user id") ||
      h.includes("user_id") ||
      h === "userid"
    ) {
      fallbackUserColumns.push(idx);
    }

    // Product code / Item ID (giúp phân biệt các sản phẩm khác nhau trong cùng một đơn hàng)
    if (
      h.includes("mã sản phẩm") ||
      h.includes("id sản phẩm") ||
      h.includes("item id") ||
      h.includes("product id")
    ) {
      if (!("productCode" in headerMap)) headerMap.productCode = idx;
    }

    // Product name
    if (
      h.includes("tên sản phẩm") ||
      h.includes("tên item") ||
      h.includes("product name") ||
      h.includes("item name") ||
      h.includes("tên hàng") ||
      h.includes("mặt hàng")
    ) {
      if (!("productName" in headerMap)) headerMap.productName = idx;
    }

    // Merchant / Restaurant / Shop name fallback (dùng cho đơn ShopeeFood khi không có cột Tên sản phẩm)
    if (
      h.includes("tên quán") ||
      h.includes("tên nhà hàng") ||
      h.includes("restaurant name") ||
      h.includes("merchant name") ||
      h.includes("tên cửa hàng") ||
      h.includes("tên shop") ||
      h.includes("shop name")
    ) {
      if (!("merchantName" in headerMap)) headerMap.merchantName = idx;
    }

    // Order Value / GMV
    if (
      h.includes("giá trị") ||
      h.includes("tổng giá trị") ||
      h.includes("order amount") ||
      h.includes("total purchase") ||
      h.includes("actual_amount") ||
      h.includes("actual amount") ||
      h.includes("gmv") ||
      h.includes("thanh toán")
    ) {
      if (!("orderValue" in headerMap)) headerMap.orderValue = idx;
    }

    // Commission (Loại bỏ các cột trạng thái/tỷ lệ để tránh lấy nhầm 0đ)
    const isExcludedComm =
      h.includes("trạng thái") ||
      h.includes("tình trạng") ||
      h.includes("status") ||
      h.includes("tỷ lệ") ||
      h.includes("rate") ||
      h.includes("%") ||
      h.includes("loại") ||
      h.includes("type") ||
      h.includes("chính sách");

    if (!isExcludedComm) {
      if (
        h.includes("tổng hoa hồng đơn") ||
        h.includes("total order commission") ||
        h.includes("order total commission") ||
        h.includes("affiliate_net_commission")
      ) {
        headerMap.orderTotalCommission = idx;
      } else if (h.includes("capped_commission")) {
        // Chỉ dùng capped_commission làm tổng đơn nếu không có cột tổng đã bao gồm Xtra/nhãn hàng
        if (!("orderTotalCommission" in headerMap)) headerMap.orderTotalCommission = idx;
      } else if (
        h.includes("tổng hoa hồng") ||
        h.includes("total commission") ||
        h.includes("hoa hồng thực nhận") ||
        h.includes("hoa hồng ước tính") ||
        h.includes("estimated commission") ||
        h.includes("estimated_total_commission") ||
        h.includes("pub_commission") ||
        h.includes("pub commission")
      ) {
        if (!("totalCommission" in headerMap)) headerMap.totalCommission = idx;
      } else if (
        h.includes("hoa hồng sản phẩm") ||
        h.includes("product commission") ||
        h.includes("item commission") ||
        h.includes("item_commission")
      ) {
        if (!("productCommission" in headerMap)) headerMap.productCommission = idx;
      } else if (
        h.includes("hoa hồng đơn hàng") ||
        h.includes("order commission")
      ) {
        if (!("orderCommission" in headerMap)) headerMap.orderCommission = idx;
      } else if (
        h.includes("hoa hồng") ||
        h.includes("thù lao") ||
        h.includes("commission") ||
        h.includes("thu nhập")
      ) {
        if (!("commission" in headerMap)) headerMap.commission = idx;
      }
    }

    // Trạng thái hoa hồng / Commission status
    if (
      h.includes("trạng thái hoa hồng") ||
      h.includes("tình trạng hoa hồng") ||
      h.includes("commission status") ||
      h.includes("validation status") ||
      h.includes("đối soát")
    ) {
      if (!("commissionStatus" in headerMap)) headerMap.commissionStatus = idx;
    }

    // Status
    if (
      h.includes("trạng thái đơn hàng") ||
      h.includes("tình trạng đơn hàng") ||
      h.includes("order status") ||
      h.includes("conversion_status") ||
      h.includes("conversion status") ||
      h.includes("trạng thái") ||
      h.includes("status") ||
      h.includes("tình trạng")
    ) {
      if (h.includes("đơn hàng") || h.includes("order") || h.includes("conversion") || !("status" in headerMap)) {
        headerMap.status = idx;
      }
    }

    // Thời gian hoàn thành / Thời gian hoa hồng hoàn thành
    if (
      h.includes("thời gian hoa hồng hoàn thành") ||
      h.includes("thời gian hoàn thành") ||
      h.includes("ngày hoàn thành") ||
      h.includes("complete time") ||
      h.includes("completion time") ||
      h.includes("commission complete time")
    ) {
      if (!("completedAt" in headerMap)) headerMap.completedAt = idx;
    }

    // Order time (ưu tiên cột thời gian đặt hàng, tránh lấy nhầm Thời gian Click hoặc Thời gian hoàn thành)
    if (
      h.includes("thời gian đặt hàng") ||
      h.includes("ngày đặt") ||
      h.includes("order time") ||
      h.includes("purchase time")
    ) {
      headerMap.orderedAt = idx;
    } else if (
      (h.includes("thời gian") || h.includes("created")) &&
      !h.includes("hoàn thành") &&
      !h.includes("complete") &&
      !h.includes("click")
    ) {
      if (!("orderedAt" in headerMap)) headerMap.orderedAt = idx;
    } else if (h.includes("thời gian") && !("fallbackTime" in headerMap)) {
      headerMap.fallbackTime = idx;
    }
  });

  if (!("orderedAt" in headerMap) && "fallbackTime" in headerMap) {
    headerMap.orderedAt = headerMap.fallbackTime;
  }
  const allSubIdCandidates = [...subIdColumns, ...fallbackUserColumns];
  if (!("subId" in headerMap) && allSubIdCandidates.length > 0) {
    headerMap.subId = allSubIdCandidates[0];
  }

  const userPercent = typeof options?.userCashbackPercent === "number" && !isNaN(options.userCashbackPercent)
    ? options.userCashbackPercent
    : (100 - (options?.safetyMarginPercent ?? DEFAULT_BOOSTER_SETTINGS.safetyMarginPercent));
  const safeMultiplier = Math.max(0.5, Math.min(0.98, userPercent / 100));

  interface RawOrderRow {
    orderId: string;
    platform: "Shopee" | "ShopeeFood";
    subId: string;
    userId: string | null;
    productCode: string;
    productName: string;
    orderValue: number;
    orderTotalComm: number;
    itemComm: number;
    rawStatus: string;
    rawCommissionStatus: string;
    rawCompletedAt: string;
    rawOrderedAt: string;
    completedDate: Date | null;
    orderedDate: Date | null;
    isCommPending: boolean;
    isCommRejected: boolean;
    isOrderCompleted: boolean;
    isCommPaid: boolean;
  }

  const moneyColIndices = [
    headerMap.orderValue,
    headerMap.orderTotalCommission,
    headerMap.totalCommission,
    headerMap.productCommission,
    headerMap.orderCommission,
    headerMap.commission,
  ].filter((idx): idx is number => idx !== undefined);
  const dotIsDecimal = detectCsvDotIsDecimal(rows, headerRowIndex, moneyColIndices);
  const parseMoney = (val: unknown, rowOrderValue?: number): number => {
    const parsed = parseShopeeMoney(val, { dotIsDecimal });
    // Safety net even on single-row ambiguous CSVs: if a single-dot 3-digit commission (e.g. "747.375")
    // was parsed as thousands (> orderValue), reinterpret it as a decimal fraction.
    if (!dotIsDecimal && rowOrderValue && rowOrderValue > 0 && parsed > rowOrderValue) {
      const cleaned = String(val ?? "").replace(/[₫đVNDvndUSD$\s]/g, "").trim();
      if (/^[1-9]\d{0,2}\.\d{3}$/.test(cleaned)) {
        return parseShopeeMoney(cleaned, { dotIsDecimal: true });
      }
    }
    return parsed;
  };

  const orderGroups = new Map<string, RawOrderRow[]>();

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.length === 0 || row.every((c) => !c.trim())) continue;

    const primaryOrderId = headerMap.orderId !== undefined ? String(row[headerMap.orderId] || "").trim() : "";
    const fallbackCheckoutId = headerMap.checkoutId !== undefined ? String(row[headerMap.checkoutId] || "").trim() : "";
    const rawOrderId = primaryOrderId || fallbackCheckoutId || (headerMap.orderId === undefined && headerMap.checkoutId === undefined ? row[0] : "");
    const rawSubId = headerMap.subId !== undefined ? row[headerMap.subId] : "";
    const rawProductCode = headerMap.productCode !== undefined ? String(row[headerMap.productCode] || "").trim() : "";
    const isFoodRow =
      isDedicatedFoodReport ||
      orderTypeColumns.some((colIdx) => {
        const colHeader = headers[colIdx] || "";
        const val = String(row[colIdx] || "").trim();
        if (colHeader === "tenant" && val === "2") return true;
        return /shopeefood|affiliate_food|now[-_\s]?food|\bfood\b|đồ ăn/i.test(val);
      });
    const rowPlatform: "Shopee" | "ShopeeFood" = isFoodRow ? "ShopeeFood" : "Shopee";
    const primaryNameVal = headerMap.productName !== undefined ? String(row[headerMap.productName] || "").trim() : "";
    const merchantNameVal = headerMap.merchantName !== undefined ? String(row[headerMap.merchantName] || "").trim() : "";
    const rawProductName =
      primaryNameVal ||
      merchantNameVal ||
      (rowPlatform === "ShopeeFood" ? "Đơn ShopeeFood" : "Sản phẩm Shopee");
    const rawOrderValue = headerMap.orderValue !== undefined ? row[headerMap.orderValue] : 0;
    const rawStatus = headerMap.status !== undefined ? row[headerMap.status] : "pending";
    const rawCommissionStatus = headerMap.commissionStatus !== undefined ? row[headerMap.commissionStatus] : "";
    const rawCompletedAt = headerMap.completedAt !== undefined ? row[headerMap.completedAt] : "";
    const rawOrderedAt = headerMap.orderedAt !== undefined ? row[headerMap.orderedAt] : "";

    const orderId = String(rawOrderId || "").trim();
    if (!orderId || orderId.length < 3) continue;

    let subId = String(rawSubId || "").trim();
    let parsedUserId = parseUserIdFromSubId(subId);
    if (!parsedUserId && allSubIdCandidates.length > 1) {
      for (const colIdx of allSubIdCandidates) {
        const candidate = String(row[colIdx] || "").trim();
        const candidateUserId = parseUserIdFromSubId(candidate);
        if (candidateUserId) {
          subId = candidate;
          parsedUserId = candidateUserId;
          break;
        }
      }
    }
    const orderValue = parseMoney(rawOrderValue);

    const orderTotalComm = headerMap.orderTotalCommission !== undefined ? parseMoney(row[headerMap.orderTotalCommission], orderValue) : 0;
    const totalComm = headerMap.totalCommission !== undefined ? parseMoney(row[headerMap.totalCommission], orderValue) : 0;
    const prodComm = headerMap.productCommission !== undefined ? parseMoney(row[headerMap.productCommission], orderValue) : 0;
    const orderComm = headerMap.orderCommission !== undefined ? parseMoney(row[headerMap.orderCommission], orderValue) : 0;
    const anyComm = headerMap.commission !== undefined ? parseMoney(row[headerMap.commission], orderValue) : 0;

    const itemComm = Math.max(totalComm, prodComm + orderComm, anyComm);

    const lowerStatus = rawStatus.toLowerCase();
    const lowerCommStatus = rawCommissionStatus.toLowerCase();

    const isCommPending =
      lowerCommStatus.includes("chờ") ||
      lowerCommStatus.includes("đối soát") ||
      lowerCommStatus.includes("pending") ||
      lowerCommStatus.includes("processing") ||
      lowerCommStatus.includes("unpaid");

    const isCommRejected =
      lowerStatus.includes("hủy") ||
      lowerStatus.includes("huỷ") ||
      lowerStatus.includes("thất bại") ||
      lowerStatus.includes("trả hàng") ||
      lowerStatus.includes("hoàn tiền") ||
      lowerStatus.includes("không hợp lệ") ||
      lowerStatus.includes("vi phạm") ||
      lowerStatus.includes("cancelled") ||
      lowerStatus.includes("canceled") ||
      lowerStatus.includes("rejected") ||
      lowerStatus.includes("refund") ||
      lowerStatus.includes("return") ||
      lowerStatus.includes("invalid") ||
      lowerStatus.includes("ineligible") ||
      lowerStatus.includes("void") ||
      lowerStatus === "3" ||
      lowerCommStatus.includes("hủy") ||
      lowerCommStatus.includes("huỷ") ||
      lowerCommStatus.includes("từ chối") ||
      lowerCommStatus.includes("trả hàng") ||
      lowerCommStatus.includes("hoàn tiền") ||
      lowerCommStatus.includes("không hợp lệ") ||
      lowerCommStatus.includes("vi phạm") ||
      lowerCommStatus.includes("cancelled") ||
      lowerCommStatus.includes("canceled") ||
      lowerCommStatus.includes("rejected") ||
      lowerCommStatus.includes("refund") ||
      lowerCommStatus.includes("return") ||
      lowerCommStatus.includes("invalid") ||
      lowerCommStatus.includes("ineligible") ||
      lowerCommStatus.includes("void");

    const isOrderCompleted =
      lowerStatus.includes("hoàn thành") ||
      lowerStatus.includes("thành công") ||
      lowerStatus.includes("completed") ||
      lowerStatus.includes("success") ||
      lowerStatus.includes("approved") ||
      lowerStatus === "2";

    const isCommPaid =
      lowerCommStatus.includes("đã thanh toán") ||
      lowerCommStatus.includes("paid");

    const itemRow: RawOrderRow = {
      orderId,
      platform: rowPlatform,
      subId,
      userId: parsedUserId,
      productCode: rawProductCode,
      productName: String(rawProductName || (rowPlatform === "ShopeeFood" ? "Đơn ShopeeFood" : "Sản phẩm Shopee")).trim() || (rowPlatform === "ShopeeFood" ? "Đơn ShopeeFood" : "Sản phẩm Shopee"),
      orderValue,
      orderTotalComm,
      itemComm,
      rawStatus,
      rawCommissionStatus,
      rawCompletedAt,
      rawOrderedAt,
      completedDate: parseShopeeDate(rawCompletedAt),
      orderedDate: parseShopeeDate(rawOrderedAt),
      isCommPending,
      isCommRejected,
      isOrderCompleted,
      isCommPaid,
    };

    const existingGroup = orderGroups.get(orderId);
    if (existingGroup) {
      existingGroup.push(itemRow);
    } else {
      orderGroups.set(orderId, [itemRow]);
    }
  }

  const validOrders: ParsedShopeeOrder[] = [];
  const unmatchedOrders: ParsedShopeeOrder[] = [];
  let totalCommission = 0;
  let totalNetCommission = 0;
  let totalCashback = 0;

  // Gộp các dòng thuộc cùng 1 Mã đơn hàng (Shopee CSV xuất 1 dòng cho mỗi sản phẩm trong đơn)
  for (const [orderId, rawItems] of orderGroups.entries()) {
    // Khử các dòng trùng lặp y hệt (tránh cộng đúp nếu admin paste/nối file trùng dòng)
    const seenRowSignatures = new Set<string>();
    const uniqueItems: RawOrderRow[] = [];
    for (const item of rawItems) {
      const sig = `${item.productCode}|${item.productName}|${item.orderValue}|${item.itemComm}|${item.orderTotalComm}`;
      if (!seenRowSignatures.has(sig)) {
        seenRowSignatures.add(sig);
        uniqueItems.push(item);
      }
    }

    const orderPlatform: "Shopee" | "ShopeeFood" = uniqueItems.some((i) => i.platform === "ShopeeFood")
      ? "ShopeeFood"
      : "Shopee";

    const bestUserItem = uniqueItems.find((i) => i.userId) || uniqueItems.find((i) => i.subId) || uniqueItems[0];
    const subId = bestUserItem.subId;
    const parsedUserId = bestUserItem.userId;

    const activeItems = uniqueItems.filter((i) => !i.isCommRejected);
    const allRejected = activeItems.length === 0;
    const statusItems = activeItems.length > 0 ? activeItems : uniqueItems;

    const maxOrderTotalComm = allRejected ? 0 : Math.max(0, ...activeItems.map((i) => i.orderTotalComm));
    const sumItemComm = allRejected ? 0 : activeItems.reduce((sum, i) => sum + i.itemComm, 0);
    // Nếu có cột "Tổng hoa hồng đơn hàng" thì ưu tiên lấy MAX trên nhóm các item hợp lệ (không bị hủy/hoàn);
    // ngược lại cộng dồn hoa hồng từng sản phẩm hợp lệ khác nhau trong cùng đơn hàng.
    const commissionAmount = allRejected ? 0 : (maxOrderTotalComm > 0 ? maxOrderTotalComm : sumItemComm);

    // Tính tổng giá trị đơn hàng hợp lý (nếu đơn lặp orderTotalComm & orderValue y hệt thì không nhân N lần)
    const valueItems = allRejected ? uniqueItems : activeItems;
    const allSamePositiveValue =
      valueItems.length > 1 &&
      maxOrderTotalComm > 0 &&
      valueItems.every((i) => i.orderValue > 0 && i.orderValue === valueItems[0].orderValue);
    const orderValue = allSamePositiveValue
      ? valueItems[0].orderValue
      : valueItems.reduce((sum, i) => sum + i.orderValue, 0);

    // Chọn tên sản phẩm đại diện (ưu tiên dòng có hoa hồng cao nhất)
    const primaryItem = [...uniqueItems].sort((a, b) => (b.itemComm || b.orderTotalComm) - (a.itemComm || a.orderTotalComm))[0];
    const distinctNames = Array.from(new Set(uniqueItems.map((i) => i.productName).filter(Boolean)));
    const productName =
      distinctNames.length > 1
        ? `${primaryItem.productName} (+${distinctNames.length - 1} sp)`
        : primaryItem.productName;

    // Chuẩn hóa thời gian đặt & hoàn thành theo múi giờ Việt Nam (+07:00) -> ISO UTC
    const orderedDates = uniqueItems.map((i) => i.orderedDate).filter((d): d is Date => d !== null);
    const completedDates = uniqueItems.map((i) => i.completedDate).filter((d): d is Date => d !== null);
    const orderedDate = orderedDates.length > 0 ? new Date(Math.min(...orderedDates.map((d) => d.getTime()))) : null;
    const completedDate = completedDates.length > 0 ? new Date(Math.max(...completedDates.map((d) => d.getTime()))) : null;

    // Xác định trạng thái đơn tổng hợp: chỉ đánh dấu completed khi Shopee ghi rõ "Đã thanh toán"
    const anyPaid = statusItems.some((i) => !i.isCommRejected && i.isCommPaid);
    const anyCommPending = statusItems.some((i) => !i.isCommRejected && i.isCommPending);
    const anyOrderCompleted = statusItems.some((i) => !i.isCommRejected && i.isOrderCompleted);

    let status: "pending" | "completed" | "rejected" = "pending";
    let orderNote: string | undefined = undefined;
    const completedLabel = formatVnDateShort(completedDate);
    const completedTag = completedLabel ? `Shopee HT ${completedLabel}` : "";

    if (allRejected) {
      status = "rejected";
      orderNote = "Shopee đã hủy hoặc từ chối hoa hồng đơn hàng này";
    } else if (anyCommPending) {
      status = "pending";
      orderNote = completedTag ? `${completedTag} · Chờ Shopee đối soát` : "Chờ Shopee đối soát";
    } else if (anyPaid) {
      status = "completed";
      orderNote = completedTag || undefined;
    } else if (anyOrderCompleted) {
      // Giữ pending cho đến khi Shopee báo "Đã thanh toán" hoặc Admin duyệt giải ngân
      status = "pending";
      orderNote = completedTag ? `${completedTag} · Chờ Shopee đối soát` : "Chờ Shopee đối soát";
    } else {
      status = "pending";
    }

    // Bóc tách thuế & phí: 10% TNCN + 1% phí sàn -> hoa hồng thực nhận = 89%
    const netCommission = allRejected ? 0 : Math.round(commissionAmount * 0.89);
    const cashbackAmount = allRejected ? 0 : Math.round(netCommission * safeMultiplier);

    const parsedOrder: ParsedShopeeOrder = {
      orderId,
      platform: orderPlatform,
      subId,
      userId: parsedUserId,
      productName,
      orderValue,
      commissionAmount,
      netCommission,
      cashbackAmount,
      status,
      orderedAt: orderedDate ? orderedDate.toISOString() : new Date().toISOString(),
      completedAt: completedDate ? completedDate.toISOString() : undefined,
      rawStatus: primaryItem.rawStatus,
      rawCommissionStatus: primaryItem.rawCommissionStatus || undefined,
      note: orderNote,
    };

    if (parsedUserId) {
      validOrders.push(parsedOrder);
      totalCommission += commissionAmount;
      totalNetCommission += netCommission;
      totalCashback += cashbackAmount;
    } else {
      unmatchedOrders.push(parsedOrder);
    }
  }

  const detectedHeadersSummary: Record<string, string> = {};
  for (const [key, colIdx] of Object.entries(headerMap)) {
    detectedHeadersSummary[key] = headers[colIdx] || `Cột #${colIdx + 1}`;
  }

  return {
    totalRows: validOrders.length + unmatchedOrders.length,
    validOrders,
    unmatchedOrders,
    totalCommission,
    totalNetCommission,
    totalCashback,
    headersDetected: detectedHeadersSummary,
    warnings,
  };
}

/**
 * Extracts a clean DealHoàn subId token from Shopee v3 `/api/v3/report/list` `utm_content` or sub_id fields.
 * - Format A (custom `an_redir` links): `"dh1f162a518baa404eb16aca4e2d2c4b8d----"` -> returns `"dh1f162a518baa404eb16aca4e2d2c4b8d"`
 * - Format B (Shopee in-app share): `"0123456789abcdef0123456789abcdef-AppS-ios-1480"` -> NOT a user subId (`userId: null`)
 */
export function extractSubIdFromUtmContent(rawUtm?: unknown, fallbackSubIds?: unknown[]): {
  subId: string;
  userId: string | null;
} {
  const candidates: string[] = [];
  if (typeof rawUtm === "string" && rawUtm.trim()) {
    const trimmed = rawUtm.trim();
    if (/-(?:AppS|AccS)(?:-|$)/i.test(trimmed)) {
      candidates.push(trimmed);
    } else {
      const parts = trimmed.split("-").map((p) => p.trim()).filter(Boolean);
      for (const p of parts) candidates.push(p);
      candidates.push(trimmed);
    }
  }
  if (Array.isArray(fallbackSubIds)) {
    for (const f of fallbackSubIds) {
      if (typeof f === "string" && f.trim()) candidates.push(f.trim());
    }
  }

  for (const cand of candidates) {
    const uid = parseUserIdFromSubId(cand);
    if (uid) {
      // Strip trailing Shopee sub_id separators (e.g. "dh1234----" -> "dh1234")
      const cleanToken = cand.replace(/-+$/, "").trim() || cand;
      return { subId: cleanToken, userId: uid };
    }
  }

  const firstRaw = candidates.find((c) => !/^-+$/.test(c)) || "";
  return { subId: firstRaw, userId: null };
}

function toShopeeVnd(raw: unknown, moneyScale: number): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  const num = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.max(0, Math.round(num / moneyScale));
}

function parseUnixSec(raw: unknown): Date | null {
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  // Handle both unix seconds (10 digits) and unix ms (13 digits)
  const ms = n > 1e12 ? n : n * 1000;
  const d = new Date(ms);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Parses Shopee Affiliate `/api/v3/report/list` JSON responses (both `tenant=2` ShopeeFood
 * and `tenant=0` Shopee Marketplace, as well as AddLiveTag `shopeefood/orders.php` snapshots).
 *
 * Verified Shopee `/api/v3/report/list` rules:
 * - All monetary integers (`actual_amount`, `gross_commission`, `capped_commission`,
 *   `affiliate_net_commission`, `item_commission`, `checkout_cap`) are scaled by 100,000 (1e5).
 * - For ShopeeFood (`tenant = 2`), `order_sn` is always empty; `checkout_id` (= `orders[0].order_id`)
 *   is the canonical unique order key.
 * - `conversion_status`: 1 = pending, 2 = completed (delivered, awaiting affiliate payout), 3 = rejected/fraud.
 *   Never trust string `checkout_status` (completed ShopeeFood orders still show "Waiting for payment").
 * - `actual_amount` is the true discounted line payment (including qty); never multiply `item_price * qty`.
 * - `capped_commission` (or numeric `affiliate_net_commission`) reflects the 25,000đ/order ShopeeFood cap.
 */
export function parseShopeeApiReport(
  payload: unknown,
  options?: {
    safetyMarginPercent?: number;
    userCashbackPercent?: number;
    forcePlatform?: "Shopee" | "ShopeeFood";
    moneyScale?: number;
  }
): ParseReportResult {
  const warnings: string[] = [];
  const rawObj = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  const rawList: Record<string, unknown>[] = Array.isArray(payload)
    ? (payload as Record<string, unknown>[])
    : Array.isArray((rawObj?.data as Record<string, unknown> | undefined)?.list)
      ? ((rawObj!.data as Record<string, unknown>).list as Record<string, unknown>[])
      : Array.isArray(rawObj?.list)
        ? (rawObj!.list as Record<string, unknown>[])
        : [];

  if (rawList.length === 0) {
    return {
      totalRows: 0,
      validOrders: [],
      unmatchedOrders: [],
      totalCommission: 0,
      totalNetCommission: 0,
      totalCashback: 0,
      headersDetected: { format: "shopee_api_v3_json" },
      warnings: ["Báo cáo JSON không có đơn hàng nào trong khoảng thời gian đã chọn."],
    };
  }

  const userPercent =
    typeof options?.userCashbackPercent === "number" && !isNaN(options.userCashbackPercent)
      ? options.userCashbackPercent
      : 100 - (options?.safetyMarginPercent ?? DEFAULT_BOOSTER_SETTINGS.safetyMarginPercent);
  const safeMultiplier = Math.max(0.5, Math.min(0.98, userPercent / 100));
  const moneyScale =
    typeof options?.moneyScale === "number" && options.moneyScale > 0 ? options.moneyScale : 100_000;

  const validOrders: ParsedShopeeOrder[] = [];
  const unmatchedOrders: ParsedShopeeOrder[] = [];
  const seenKeys = new Set<string>();
  let totalCommission = 0;
  let totalNetCommission = 0;
  let totalCashback = 0;

  for (const checkout of rawList) {
    if (!checkout || typeof checkout !== "object") continue;

    const ordersArr = Array.isArray(checkout.orders)
      ? (checkout.orders as Record<string, unknown>[])
      : [];
    const firstOrder = ordersArr[0] || null;

    const checkoutOrderSn = String(
      checkout.order_sn ?? firstOrder?.order_sn ?? ""
    ).trim();
    const checkoutId = String(
      checkout.checkout_id ?? firstOrder?.order_id ?? checkout.order_id ?? ""
    ).trim();
    const firstOrderId = String(firstOrder?.order_id ?? "").trim();
    const utmMediumStr = String(checkout.utm_medium ?? checkout.channel ?? "").toLowerCase();
    // ShopeeFood `tenant=2` JSON rows omit `"tenant": 2` and ALWAYS leave `order_sn` empty while
    // setting numeric `checkout_id` (= `orders[0].order_id`) and `checkout_cap` / `is_shopee_capped`.
    const looksLikeShopeeFoodV3 =
      !checkoutOrderSn &&
      /^\d{7,15}$/.test(checkoutId) &&
      (checkout.checkout_cap !== undefined ||
        checkout.is_shopee_capped !== undefined ||
        (firstOrderId !== "" && firstOrderId === checkoutId));
    const isFood =
      options?.forcePlatform === "ShopeeFood"
        ? true
        : options?.forcePlatform === "Shopee"
          ? Number(checkout.tenant) === 2
          : Number(checkout.tenant) === 2 ||
            String(checkout.platform || "").toLowerCase() === "shopeefood" ||
            String(checkout.order_type || "").toLowerCase() === "food" ||
            utmMediumStr.includes("food") ||
            looksLikeShopeeFoodV3;
    const platform: "Shopee" | "ShopeeFood" = isFood ? "ShopeeFood" : "Shopee";

    const { subId, userId } = extractSubIdFromUtmContent(checkout.utm_content, [
      checkout.sub_id,
      checkout.sub_id1,
      checkout.sub_id2,
      checkout.sub_id3,
      checkout.sub_id4,
      checkout.sub_id5,
      checkout.sub1,
      checkout.sub_1,
    ]);

    const parseFiniteNonNegative = (raw: unknown): number | null => {
      if (raw === undefined || raw === null || raw === "") return null;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };

    const getItemShopeeCommRaw = (it: Record<string, unknown>): number => {
      if (Number(it.is_fraud ?? 0) === 1 || Number(it.affiliate_item_status ?? 0) === 3) return 0;
      return parseFiniteNonNegative(it.item_commission) ?? 0;
    };

    const getItemBrandCommRaw = (it: Record<string, unknown>): number => {
      if (Number(it.is_fraud ?? 0) === 1 || Number(it.affiliate_item_status ?? 0) === 3) return 0;
      return (
        parseFiniteNonNegative(
          it.capped_brand_commission ??
            it.brand_commission ??
            it.item_brand_commission ??
            it.seller_commission
        ) ?? 0
      );
    };

    // Shopee v3 `/api/v3/report/list` separates Shopee base commission (`capped_commission`, capped at 40k/25k)
    // from uncapped Seller/Xtra commission (`total_brand_commission` / item `capped_brand_commission`).
    // Combined total is reported in `affiliate_net_commission` (final net payout) and `estimated_total_commission`.
    const cappedRaw = parseFiniteNonNegative(checkout.capped_commission);
    const totalBrandRaw = parseFiniteNonNegative(
      checkout.total_brand_commission ?? checkout.brand_commission ?? checkout.seller_commission
    );
    const netAffRaw = parseFiniteNonNegative(checkout.affiliate_net_commission);
    const estTotalRaw = parseFiniteNonNegative(checkout.estimated_total_commission);
    const estMcnRaw = parseFiniteNonNegative(checkout.estimated_total_commission_with_mcn);

    // Multi-shop Shopee (`tenant=0`) checkouts can contain multiple distinct `order_sn` entries in `orders[]`.
    // Split those into individual orders so every shop order is tracked accurately instead of dropping orders[1..N].
    const distinctShopeeSubOrders = !isFood
      ? ordersArr.filter((ord) => ord && typeof ord === "object" && String(ord.order_sn || "").trim().length >= 3)
      : [];
    const distinctOrderSnSet = new Set(
      distinctShopeeSubOrders.map((ord) => String(ord.order_sn || "").trim().toUpperCase())
    );
    const splitBySubOrder = distinctShopeeSubOrders.length > 1 && distinctOrderSnSet.size > 1;

    const totalCheckoutShopeeItemsRaw = splitBySubOrder
      ? distinctShopeeSubOrders.reduce((sum, ord) => {
          const items = Array.isArray(ord.items) ? (ord.items as Record<string, unknown>[]) : [];
          return sum + items.reduce((s, it) => (it && typeof it === "object" ? s + getItemShopeeCommRaw(it) : s), 0);
        }, 0)
      : 0;

    const totalCheckoutBrandItemsRaw = splitBySubOrder
      ? distinctShopeeSubOrders.reduce((sum, ord) => {
          const items = Array.isArray(ord.items) ? (ord.items as Record<string, unknown>[]) : [];
          return sum + items.reduce((s, it) => (it && typeof it === "object" ? s + getItemBrandCommRaw(it) : s), 0);
        }, 0)
      : 0;

    const totalCheckoutActualRaw = splitBySubOrder
      ? distinctShopeeSubOrders.reduce((sum, ord) => {
          const items = Array.isArray(ord.items) ? (ord.items as Record<string, unknown>[]) : [];
          return (
            sum +
            items.reduce((s, it) => {
              if (!it || typeof it !== "object") return s;
              if (Number(it.is_fraud ?? 0) === 1 || Number(it.affiliate_item_status ?? 0) === 3) return s;
              const a = parseFiniteNonNegative(it.actual_amount) ?? 0;
              return s + a;
            }, 0)
          );
        }, 0)
      : 0;

    const units: Array<{
      orderId: string;
      unitOrder: Record<string, unknown> | null;
      unitItems: Record<string, unknown>[];
      isSplitSubOrder: boolean;
    }> = splitBySubOrder
      ? distinctShopeeSubOrders.map((ord) => ({
          orderId: String(ord.order_sn || "").trim(),
          unitOrder: ord,
          unitItems: Array.isArray(ord.items)
            ? (ord.items as Record<string, unknown>[]).filter((it) => Boolean(it && typeof it === "object"))
            : [],
          isSplitSubOrder: true,
        }))
      : [
          {
            orderId: checkoutOrderSn || checkoutId,
            unitOrder: firstOrder,
            unitItems: ordersArr.flatMap((ord) =>
              Array.isArray(ord?.items)
                ? (ord.items as Record<string, unknown>[]).filter((it) => Boolean(it && typeof it === "object"))
                : []
            ),
            isSplitSubOrder: false,
          },
        ];

    for (const unit of units) {
      const orderId = unit.orderId;
      if (!orderId || orderId.length < 3) continue;

      const dedupKey = `${platform}:${orderId.toUpperCase()}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      const allItems = unit.unitItems;
      const unitOrder = unit.unitOrder;

      const conversionStatus = Number(checkout.conversion_status ?? 0);
      const displayOrderStatus = Number(unitOrder?.display_order_status ?? 0);
      const unitOrderStatusStr = String(unitOrder?.order_status ?? "").toUpperCase();
      const isUnitOrderCancelled =
        unitOrderStatusStr.includes("CANCEL") ||
        unitOrderStatusStr.includes("INVALID") ||
        unitOrderStatusStr.includes("REJECT") ||
        unitOrderStatusStr.includes("RETURN") ||
        unitOrderStatusStr.includes("REFUND");
      const allItemsFraudOrRejected =
        allItems.length > 0 &&
        allItems.every(
          (it) =>
            Number(it.is_fraud ?? 0) === 1 ||
            Number(it.fraud_status ?? 0) === 3 ||
            Number(it.affiliate_item_status ?? 0) === 3
        );
      const isRejected =
        conversionStatus === 3 ||
        displayOrderStatus === 3 ||
        isUnitOrderCancelled ||
        allItemsFraudOrRejected;

      // Order value = sum of raw actual_amount across items (already includes qty & voucher discounts)
      const rawItemsActualSum = allItems.reduce((sum, it) => {
        const a = Number(it.actual_amount ?? 0);
        return sum + (Number.isFinite(a) && a > 0 ? a : 0);
      }, 0);
      const orderValue =
        rawItemsActualSum > 0
          ? toShopeeVnd(rawItemsActualSum, moneyScale)
          : unit.isSplitSubOrder
            ? toShopeeVnd(unitOrder?.actual_amount ?? unitOrder?.order_amount, moneyScale)
            : toShopeeVnd(checkout.actual_amount ?? checkout.gmv ?? checkout.order_amount, moneyScale);

      // Total commission = Shopee platform commission (capped at 40k/25k) + Seller/Brand Xtra commission (uncapped).
      let commissionAmount = 0;
      if (!isRejected) {
        const itemsShopeeCommRaw = allItems.reduce((sum, it) => sum + getItemShopeeCommRaw(it), 0);
        const itemsBrandCommRaw = allItems.reduce((sum, it) => sum + getItemBrandCommRaw(it), 0);

        if (unit.isSplitSubOrder) {
          const scaledShopeeRaw =
            itemsShopeeCommRaw > 0 &&
            cappedRaw !== null &&
            totalCheckoutShopeeItemsRaw > 0 &&
            cappedRaw < totalCheckoutShopeeItemsRaw
              ? Math.round((itemsShopeeCommRaw * cappedRaw) / totalCheckoutShopeeItemsRaw)
              : itemsShopeeCommRaw;

          let scaledBrandRaw = 0;
          if (totalCheckoutBrandItemsRaw > 0) {
            scaledBrandRaw =
              totalBrandRaw !== null && totalBrandRaw < totalCheckoutBrandItemsRaw
                ? Math.round((itemsBrandCommRaw * totalBrandRaw) / totalCheckoutBrandItemsRaw)
                : itemsBrandCommRaw;
          } else if (totalBrandRaw !== null && totalBrandRaw > 0) {
            // Fallback if brand commission is only present at checkout level
            const weightNum = totalCheckoutShopeeItemsRaw > 0 ? itemsShopeeCommRaw : rawItemsActualSum;
            const weightDen = totalCheckoutShopeeItemsRaw > 0 ? totalCheckoutShopeeItemsRaw : totalCheckoutActualRaw;
            if (weightNum > 0 && weightDen > 0) {
              scaledBrandRaw = Math.round((totalBrandRaw * weightNum) / weightDen);
            }
          }

          let combinedUnitRaw = scaledShopeeRaw + scaledBrandRaw;

          // Respect MCN net deduction if affiliate_net_commission is lower than combined checkout total
          const expectedCheckoutShopeeRaw =
            cappedRaw !== null && totalCheckoutShopeeItemsRaw > 0
              ? Math.min(totalCheckoutShopeeItemsRaw, cappedRaw)
              : totalCheckoutShopeeItemsRaw;
          const expectedCheckoutBrandRaw =
            totalCheckoutBrandItemsRaw > 0
              ? totalBrandRaw !== null
                ? Math.min(totalCheckoutBrandItemsRaw, totalBrandRaw)
                : totalCheckoutBrandItemsRaw
              : totalBrandRaw ?? 0;
          const expectedCheckoutCombinedRaw = expectedCheckoutShopeeRaw + expectedCheckoutBrandRaw;
          const netAffExcludesBrand =
            expectedCheckoutBrandRaw > 0 &&
            cappedRaw !== null &&
            netAffRaw === cappedRaw &&
            (estTotalRaw ?? 0) >= expectedCheckoutCombinedRaw;

          if (
            combinedUnitRaw > 0 &&
            netAffRaw !== null &&
            netAffRaw > 0 &&
            !netAffExcludesBrand &&
            expectedCheckoutCombinedRaw > 0 &&
            netAffRaw < expectedCheckoutCombinedRaw
          ) {
            combinedUnitRaw = Math.round((combinedUnitRaw * netAffRaw) / expectedCheckoutCombinedRaw);
          }

          if (combinedUnitRaw > 0) {
            commissionAmount = toShopeeVnd(combinedUnitRaw, moneyScale);
          } else {
            commissionAmount = toShopeeVnd(unitOrder?.order_commission ?? unitOrder?.commission, moneyScale);
          }
        } else {
          const effectiveBrandRaw = totalBrandRaw !== null ? totalBrandRaw : itemsBrandCommRaw;
          const cappedPlusBrandRaw =
            cappedRaw !== null || totalBrandRaw !== null || itemsBrandCommRaw > 0
              ? (cappedRaw ?? itemsShopeeCommRaw) + effectiveBrandRaw
              : null;

          // Guard against payloads where affiliate_net_commission only reflects capped platform commission without brand Xtra
          const netAffExcludesBrand =
            effectiveBrandRaw > 0 &&
            cappedRaw !== null &&
            netAffRaw === cappedRaw &&
            ((estTotalRaw ?? 0) >= (cappedPlusBrandRaw ?? 0) || (cappedPlusBrandRaw ?? 0) > cappedRaw);

          const estTotalExcludesBrand =
            effectiveBrandRaw > 0 &&
            cappedRaw !== null &&
            estTotalRaw === cappedRaw &&
            (cappedPlusBrandRaw ?? 0) > cappedRaw;

          let resolvedRaw: number | null = null;
          if (netAffRaw !== null && netAffRaw > 0 && !netAffExcludesBrand) {
            resolvedRaw = netAffRaw;
          } else if (estTotalRaw !== null && estTotalRaw > 0 && !estTotalExcludesBrand) {
            resolvedRaw = estTotalRaw;
          } else if (cappedPlusBrandRaw !== null && cappedPlusBrandRaw > 0) {
            resolvedRaw = cappedPlusBrandRaw;
          } else if (estMcnRaw !== null && estMcnRaw > 0) {
            resolvedRaw = estMcnRaw;
          } else if (itemsShopeeCommRaw + itemsBrandCommRaw > 0) {
            resolvedRaw = itemsShopeeCommRaw + itemsBrandCommRaw;
          } else if (
            netAffRaw === 0 ||
            estTotalRaw === 0 ||
            cappedPlusBrandRaw === 0 ||
            estMcnRaw === 0
          ) {
            resolvedRaw = 0;
          }

          if (resolvedRaw !== null) {
            commissionAmount = toShopeeVnd(resolvedRaw, moneyScale);
          }
        }
      }

      // Build descriptive product / restaurant name
      const sortedItems = [...allItems].sort(
        (a, b) =>
          (getItemShopeeCommRaw(b) + getItemBrandCommRaw(b) || Number(b.actual_amount ?? 0)) -
          (getItemShopeeCommRaw(a) + getItemBrandCommRaw(a) || Number(a.actual_amount ?? 0))
      );
      const primaryItem = sortedItems[0] || null;
      const shopName = String(primaryItem?.shop_name ?? unitOrder?.shop_name ?? checkout.shop_name ?? "").trim();
      const primaryItemName = String(primaryItem?.item_name ?? checkout.item_name ?? "").trim();
      const distinctItemNames = Array.from(
        new Set(allItems.map((it) => String(it.item_name || "").trim()).filter(Boolean))
      );
      let productName: string;
      if (isFood) {
        const baseDish =
          distinctItemNames.length > 1 && primaryItemName
            ? `${primaryItemName} (+${distinctItemNames.length - 1} món)`
            : primaryItemName;
        if (shopName && baseDish && !baseDish.toLowerCase().includes(shopName.toLowerCase())) {
          productName = `${shopName} · ${baseDish}`;
        } else {
          productName = shopName || baseDish || "Đơn ShopeeFood";
        }
      } else {
        productName =
          distinctItemNames.length > 1 && primaryItemName
            ? `${primaryItemName} (+${distinctItemNames.length - 1} sp)`
            : primaryItemName || shopName || "Sản phẩm Shopee";
      }

      // Timestamps (unix seconds; 0 = not yet occurred)
      const orderedDate =
        parseUnixSec(checkout.purchase_time) ||
        parseUnixSec(checkout.click_time) ||
        new Date();
      const completedDate =
        parseUnixSec(unitOrder?.complete_time) ||
        parseUnixSec(checkout.checkout_complete_time) ||
        null;

      // Payment validation check — only mark 'completed' when Shopee confirms payment settlement
      const valInfo =
        checkout.report_payment_validation_info &&
        typeof checkout.report_payment_validation_info === "object"
          ? (checkout.report_payment_validation_info as Record<string, unknown>)
          : null;
      const valStatusStr = String(
        valInfo?.validation_status ?? valInfo?.payment_status ?? checkout.commission_status ?? ""
      ).toLowerCase();
      const isPaid =
        valStatusStr.includes("paid") ||
        valStatusStr.includes("đã thanh toán") ||
        (valInfo?.paid_time !== undefined && Number(valInfo.paid_time) > 0);

      const completedLabel = formatVnDateShort(completedDate);
      const platformLabel = isFood ? "ShopeeFood" : "Shopee";
      const completedTag = completedLabel ? `${platformLabel} HT ${completedLabel}` : "";

      let status: "pending" | "completed" | "rejected" = "pending";
      let note: string | undefined;
      if (isRejected) {
        status = "rejected";
        note = isFood
          ? "ShopeeFood đã hủy hoặc từ chối hoa hồng đơn hàng này"
          : "Shopee đã hủy hoặc từ chối hoa hồng đơn hàng này";
      } else if (isPaid) {
        status = "completed";
        note = completedTag || undefined;
      } else if (conversionStatus === 2 || displayOrderStatus === 2) {
        status = "pending";
        note = completedTag
          ? `${completedTag} · Chờ Shopee đối soát`
          : `${platformLabel} hoàn tất · Chờ Shopee đối soát`;
      } else {
        status = "pending";
        note = isFood ? "Đơn ShopeeFood · Chờ Shopee đối soát" : "Chờ Shopee đối soát";
      }

      const netCommission = isRejected ? 0 : Math.round(commissionAmount * 0.89);
      const cashbackAmount = isRejected ? 0 : Math.round(netCommission * safeMultiplier);

      const parsedOrder: ParsedShopeeOrder = {
        orderId,
        platform,
        subId,
        userId,
        productName,
        orderValue,
        commissionAmount,
        netCommission,
        cashbackAmount,
        status,
        orderedAt: orderedDate.toISOString(),
        completedAt: completedDate ? completedDate.toISOString() : undefined,
        rawStatus: String(checkout.conversion_status ?? unitOrder?.order_status ?? "pending"),
        rawCommissionStatus: valStatusStr || undefined,
        note,
      };

      if (userId) {
        validOrders.push(parsedOrder);
        totalCommission += commissionAmount;
        totalNetCommission += netCommission;
        totalCashback += cashbackAmount;
      } else {
        unmatchedOrders.push(parsedOrder);
      }
    }
  }

  return {
    totalRows: validOrders.length + unmatchedOrders.length,
    validOrders,
    unmatchedOrders,
    totalCommission,
    totalNetCommission,
    totalCashback,
    headersDetected: {
      format: "shopee_api_v3_json",
      platform: options?.forcePlatform || "auto",
    },
    warnings,
  };
}

/**
 * Demo sample Shopee CSV data so admin can test instantly with 1 click
 */
export const SAMPLE_SHOPEE_CSV = `Mã đơn hàng,Thời gian đặt hàng,Sub_ID,Tên sản phẩm,Giá trị đơn hàng (VND),Hoa hồng ước tính (VND),Trạng thái đơn hàng
241010SHP98124,2026-10-10 14:22,u_demo-user-123,Áo Thun Polo Nam Phối Cổ Thoáng Khí,240000,24000,Hoàn thành
241010SHP98125,2026-10-10 15:10,u_demo-user-123,Serum Dưỡng Trắng Da Mờ Thâm Niacinamide,350000,42000,Chờ xử lý
241010SHP98126,2026-10-10 16:05,u_1f162a51,Bình Giữ Nhiệt Lock&Lock 500ml Inox 316,280000,28000,Hoàn thành
241010SHP98127,2026-10-10 16:30,u_1f162a51,Tai Nghe Không Dây Bluetooth True Wireless,490000,58000,Chờ xử lý
241010SHP98128,2026-10-10 16:45,dealhoan_organic,Sạc Nhanh Anker 20W USB-C PD,210000,16800,Hoàn thành`;
