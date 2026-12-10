"use client";

import QRCode from "qrcode";
import {
  buildShareTargetUrl,
  formatShareVnd,
  normalizeSharePlatform,
  sanitizeBankNameForShare,
  type ShareCardFormat,
  type ShareCardPayload,
  type ShareCardUserContext,
} from "./share-card-content";

const FONT_FAMILY = '"Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          // Append ellipsis on last line
          let last = lines[maxLines - 1];
          while (last.length > 3 && ctx.measureText(`${last}…`).width > maxWidth) {
            last = last.slice(0, -1).trimEnd();
          }
          lines[maxLines - 1] = `${last}…`;
          return lines;
        }
        current = word;
      } else {
        // Single long token
        let clipped = word;
        while (clipped.length > 3 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        lines.push(`${clipped}…`);
        if (lines.length >= maxLines) return lines;
        current = "";
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function loadBrandMark(): Promise<HTMLImageElement | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = setTimeout(() => resolve(null), 2000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = "/brand/deal-hoan-mark.png";
  });
}

async function waitForFonts(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts?.ready) return;
  await Promise.race([
    document.fonts.ready,
    new Promise<void>((resolve) => setTimeout(resolve, 600)),
  ]);
}

function drawQrCode(
  ctx: CanvasRenderingContext2D,
  url: string,
  x: number,
  y: number,
  boxSize: number
) {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
  const moduleCount = qr.modules.size;
  const padding = Math.round(boxSize * 0.085);
  const innerSize = boxSize - padding * 2;
  const cell = innerSize / moduleCount;

  // Crisp white rounded container for guaranteed camera scan contrast
  ctx.save();
  drawRoundedRect(ctx, x, y, boxSize, boxSize, 24);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "rgba(15, 23, 42, 0.08)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  for (let row = 0; row < moduleCount; row++) {
    for (let col = 0; col < moduleCount; col++) {
      if (qr.modules.get(row, col)) {
        const rx = x + padding + col * cell;
        const ry = y + padding + row * cell;
        // Slight +0.35px overlap avoids hairline anti-alias seams between adjacent modules
        ctx.fillRect(rx, ry, cell + 0.35, cell + 0.35);
      }
    }
  }
  ctx.restore();
}

function drawHeaderBrand(
  ctx: CanvasRenderingContext2D,
  logo: HTMLImageElement | null,
  x: number,
  y: number,
  lightText: boolean,
  badgeText: string,
  badgeBg: string,
  badgeColor: string,
  maxX: number
) {
  // Brand icon
  const iconSize = 68;
  ctx.save();
  if (logo) {
    drawRoundedRect(ctx, x, y, iconSize, iconSize, 18);
    ctx.clip();
    ctx.drawImage(logo, x, y, iconSize, iconSize);
  } else {
    drawRoundedRect(ctx, x, y, iconSize, iconSize, 18);
    ctx.fillStyle = "#fa4b23";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 34px ${FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Đ", x + iconSize / 2, y + iconSize / 2 + 2);
  }
  ctx.restore();

  // Brand name + tagline
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = lightText ? "#ffffff" : "#172131";
  ctx.font = `900 38px ${FONT_FAMILY}`;
  ctx.fillText("DealHoàn", x + iconSize + 18, y + 36);

  ctx.fillStyle = lightText ? "rgba(255,255,255,0.82)" : "#647082";
  ctx.font = `600 20px ${FONT_FAMILY}`;
  ctx.fillText("Săn deal · Hoàn tiền thật", x + iconSize + 18, y + 63);

  // Right verified pill
  ctx.font = `800 20px ${FONT_FAMILY}`;
  const pillTextW = ctx.measureText(badgeText).width;
  const pillW = pillTextW + 34;
  const pillH = 44;
  const pillX = maxX - pillW;
  const pillY = y + 12;

  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 999);
  ctx.fillStyle = badgeBg;
  ctx.fill();

  ctx.fillStyle = badgeColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(badgeText, pillX + pillW / 2, pillY + pillH / 2 + 1);
  ctx.restore();
}

function drawQrFooter(
  ctx: CanvasRenderingContext2D,
  targetUrl: string,
  displayUrl: string,
  refCode: string | null,
  welcomeReward: number,
  cardX: number,
  footerY: number,
  cardW: number
) {
  const footerH = 276;
  ctx.save();

  // Dark sleek footer strip for strong visual anchor + scannability
  const grad = ctx.createLinearGradient(cardX, footerY, cardX + cardW, footerY + footerH);
  grad.addColorStop(0, "#151e2e");
  grad.addColorStop(1, "#222f46");
  drawRoundedRect(ctx, cardX, footerY, cardW, footerH, 32);
  ctx.fillStyle = grad;
  ctx.fill();

  const qrSize = 216;
  const qrX = cardX + 30;
  const qrY = footerY + (footerH - qrSize) / 2;
  drawQrCode(ctx, targetUrl, qrX, qrY, qrSize);

  const textX = qrX + qrSize + 34;
  const textMaxW = cardX + cardW - textX - 30;

  // Accent pill
  const tagText = refCode
    ? `QUÀ CHÀO MỪNG +${formatShareVnd(welcomeReward)}`
    : "KIỂM TRA TIỀN HOÀN MIỄN PHÍ";
  ctx.font = `800 20px ${FONT_FAMILY}`;
  const tagW = Math.min(textMaxW, ctx.measureText(tagText).width + 30);
  drawRoundedRect(ctx, textX, qrY + 4, tagW, 38, 999);
  ctx.fillStyle = "rgba(250, 75, 35, 0.22)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 138, 92, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#ff9d76";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(tagText, textX + 15, qrY + 24);

  // Main CTA text
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 30px ${FONT_FAMILY}`;
  ctx.textBaseline = "alphabetic";
  const ctaLines = wrapTextLines(
    ctx,
    refCode
      ? "Quét QR để nhận hoàn tiền & quà tặng bạn mới"
      : "Quét QR để kiểm tra tiền hoàn trước khi mua",
    textMaxW,
    2
  );
  ctaLines.forEach((line, idx) => {
    ctx.fillText(line, textX, qrY + 86 + idx * 38);
  });

  // Branded link badge
  const pillY = refCode ? qrY + 144 : qrY + 154;
  const pillH = refCode ? 42 : 46;
  const urlLabel = displayUrl;
  ctx.font = `700 22px ${FONT_FAMILY}`;
  const urlW = Math.min(textMaxW, ctx.measureText(urlLabel).width + 30);
  drawRoundedRect(ctx, textX, pillY, urlW, pillH, 12);
  ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
  ctx.fill();
  ctx.fillStyle = "#fde68a";
  ctx.textBaseline = "middle";
  ctx.fillText(urlLabel, textX + 15, pillY + pillH / 2 + 1);

  if (refCode) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    ctx.font = `600 18px ${FONT_FAMILY}`;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(`Mã giới thiệu: ${refCode}`, textX + 2, qrY + qrSize - 2);
  }

  ctx.restore();
}

export async function renderShareCardBlob(
  payload: ShareCardPayload,
  userCtx: ShareCardUserContext,
  format: ShareCardFormat = "post"
): Promise<{ blob: Blob; dataUrl: string; width: number; height: number }> {
  await waitForFonts();
  const logo = await loadBrandMark();

  const width = 1080;
  const height = format === "story" ? 1920 : 1350;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Trình duyệt không hỗ trợ tạo ảnh Canvas.");
  }

  const { url: targetUrl, displayUrl, refCode } = buildShareTargetUrl(userCtx);
  const welcomeReward = Math.max(0, Math.round(userCtx.welcomeReward ?? 20000));
  const isStory = format === "story";

  // 1. Background per card mode
  if (payload.kind === "withdrawal") {
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, "#ecfdf5");
    bg.addColorStop(0.5, "#d1fae5");
    bg.addColorStop(1, "#f0fdf4");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Subtle decorative ambient glows
    const orb1 = ctx.createRadialGradient(width * 0.85, height * 0.12, 20, width * 0.85, height * 0.12, 420);
    orb1.addColorStop(0, "rgba(16, 185, 129, 0.22)");
    orb1.addColorStop(1, "rgba(16, 185, 129, 0)");
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, width, height);

    const orb2 = ctx.createRadialGradient(width * 0.12, height * 0.85, 20, width * 0.12, height * 0.85, 420);
    orb2.addColorStop(0, "rgba(250, 75, 35, 0.12)");
    orb2.addColorStop(1, "rgba(250, 75, 35, 0)");
    ctx.fillStyle = orb2;
    ctx.fillRect(0, 0, width, height);
  } else if (payload.kind === "invite") {
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, "#c82d0d");
    bg.addColorStop(0.48, "#fa4b23");
    bg.addColorStop(1, "#ff8743");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const orb = ctx.createRadialGradient(width * 0.82, height * 0.14, 30, width * 0.82, height * 0.14, 460);
    orb.addColorStop(0, "rgba(255, 240, 212, 0.28)");
    orb.addColorStop(1, "rgba(255, 240, 212, 0)");
    ctx.fillStyle = orb;
    ctx.fillRect(0, 0, width, height);
  } else {
    // Cashback warm studio cream-coral background
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, "#fff4eb");
    bg.addColorStop(0.52, "#fde4d4");
    bg.addColorStop(1, "#fff8f3");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const orb1 = ctx.createRadialGradient(width * 0.86, height * 0.1, 20, width * 0.86, height * 0.1, 440);
    orb1.addColorStop(0, "rgba(250, 75, 35, 0.2)");
    orb1.addColorStop(1, "rgba(250, 75, 35, 0)");
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, width, height);

    const orb2 = ctx.createRadialGradient(width * 0.14, height * 0.78, 20, width * 0.14, height * 0.78, 420);
    orb2.addColorStop(0, "rgba(16, 185, 129, 0.14)");
    orb2.addColorStop(1, "rgba(16, 185, 129, 0)");
    ctx.fillStyle = orb2;
    ctx.fillRect(0, 0, width, height);
  }

  // Safe framing (keeps Story UI safe areas top ~170px & bottom ~170px clear!)
  const padX = 64;
  const cardW = width - padX * 2; // 952px
  const topOffset = isStory ? 210 : 62;

  // Story top subtle eyebrow label
  if (isStory) {
    ctx.save();
    ctx.font = `700 22px ${FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle =
      payload.kind === "invite"
        ? "rgba(255,255,255,0.88)"
        : payload.kind === "withdrawal"
          ? "#065f46"
          : "#9a3412";
    ctx.fillText("MẸO MUA SẮM HOÀN TIỀN THẬT · DEALHOAN.COM", width / 2, 146);
    ctx.restore();
  }

  // 2. Top Brand Header
  const headerBadge =
    payload.kind === "withdrawal"
      ? payload.status === "completed"
        ? "✓ ĐÃ CHUYỂN KHOẢN"
        : "ĐANG XỬ LÝ RÚT TIỀN"
      : payload.kind === "invite"
        ? "4 SÀN · RÚT TỪ 10K"
        : "✓ HOÀN TIỀN THẬT";
  const headerBadgeBg =
    payload.kind === "invite"
      ? "rgba(255,255,255,0.2)"
      : payload.kind === "withdrawal"
        ? "#059669"
        : "#fff1ed";
  const headerBadgeColor =
    payload.kind === "invite" || payload.kind === "withdrawal" ? "#ffffff" : "#d73211";

  drawHeaderBrand(
    ctx,
    logo,
    padX,
    topOffset,
    payload.kind === "invite",
    headerBadge,
    headerBadgeBg,
    headerBadgeColor,
    width - padX
  );

  // 3. Center Main Card
  const mainCardY = topOffset + 104;
  const footerH = 276;
  const bottomMargin = isStory ? 220 : 60;
  const footerY = height - bottomMargin - footerH;
  const mainCardH = footerY - mainCardY - 28;

  ctx.save();
  ctx.shadowColor =
    payload.kind === "invite" ? "rgba(124, 24, 6, 0.25)" : "rgba(15, 23, 42, 0.08)";
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 16;
  drawRoundedRect(ctx, padX, mainCardY, cardW, mainCardH, 38);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, padX, mainCardY, cardW, mainCardH, 38);
  ctx.strokeStyle =
    payload.kind === "withdrawal"
      ? "rgba(5, 150, 105, 0.16)"
      : "rgba(250, 75, 35, 0.12)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  const innerX = padX + 48;
  const innerW = cardW - 96;

  // 4. Card body by mode
  if (payload.kind === "cashback") {
    const platform = normalizeSharePlatform(payload.platform);
    const amount = Math.max(0, Math.round(payload.cashbackAmount || 0));
    const rate = Number(payload.cashbackRate || 0);
    const isFood = platform === "ShopeeFood";

    // Platform badge + status text
    let cursorY = mainCardY + 52;
    ctx.save();
    ctx.font = `800 24px ${FONT_FAMILY}`;
    const platW = ctx.measureText(platform).width + 38;
    drawRoundedRect(ctx, innerX, cursorY, platW, 46, 999);
    ctx.fillStyle = "#fff1ed";
    ctx.fill();
    ctx.fillStyle = "#e03e14";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(platform, innerX + 19, cursorY + 24);

    if (payload.orderValue && payload.orderValue > 0) {
      const priceLabel = `Giá trị đơn: ${formatShareVnd(payload.orderValue)}`;
      ctx.fillStyle = "#647082";
      ctx.font = `700 23px ${FONT_FAMILY}`;
      ctx.textAlign = "right";
      ctx.fillText(priceLabel, innerX + innerW, cursorY + 24);
    } else if (payload.dateLabel) {
      ctx.fillStyle = "#647082";
      ctx.font = `600 22px ${FONT_FAMILY}`;
      ctx.textAlign = "right";
      ctx.fillText(payload.dateLabel, innerX + innerW, cursorY + 24);
    }
    ctx.restore();

    cursorY += 86;

    // Product title (clean 2 lines max)
    ctx.save();
    ctx.fillStyle = "#172131";
    ctx.font = `800 34px ${FONT_FAMILY}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    const titleLines = wrapTextLines(
      ctx,
      payload.productName || `Đơn hàng ${platform}`,
      innerW,
      2
    );
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, innerX, cursorY + idx * 46);
    });
    ctx.restore();

    cursorY += Math.max(1, titleLines.length) * 46 + 34;

    // Hero Emerald Cashback Reward Box
    const rewardBoxH = isStory ? 440 : 340;
    ctx.save();
    const rewardGrad = ctx.createLinearGradient(innerX, cursorY, innerX + innerW, cursorY + rewardBoxH);
    rewardGrad.addColorStop(0, "#ecfdf5");
    rewardGrad.addColorStop(0.55, "#d1fae5");
    rewardGrad.addColorStop(1, "#e6f9f0");
    drawRoundedRect(ctx, innerX, cursorY, innerW, rewardBoxH, 30);
    ctx.fillStyle = rewardGrad;
    ctx.fill();
    ctx.strokeStyle = "#86efac";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Label
    ctx.fillStyle = "#065f46";
    ctx.font = `800 24px ${FONT_FAMILY}`;
    ctx.fillText(
      payload.isEstimate ? "TIỀN HOÀN DỰ KIẾN TỪ DEALHOÀN" : "ĐÃ GHI NHẬN HOÀN TIỀN MẶT",
      innerX + innerW / 2,
      cursorY + (isStory ? 96 : 68)
    );

    // Giant Amount
    const heroValue =
      amount > 0
        ? `+${formatShareVnd(amount)}`
        : rate > 0
          ? `Hoàn đến ${rate.toLocaleString("vi-VN")}%`
          : "Hoàn tiền thật";
    const heroFontSize = heroValue.length > 13 ? 76 : heroValue.length > 10 ? 94 : 112;
    ctx.fillStyle = "#047857";
    ctx.font = `900 ${heroFontSize}px ${FONT_FAMILY}`;
    ctx.fillText(heroValue, innerX + innerW / 2, cursorY + rewardBoxH / 2 + 8);

    // Rate / highlight pill
    const rateNote =
      amount > 0 && rate > 0
        ? `Hoàn ${rate.toLocaleString("vi-VN")}% giá trị đơn · Rút tiền mặt về ngân hàng`
        : isFood
          ? "Áp dụng đơn đặt món ShopeeFood có Affiliate"
          : "Cộng dồn mọi voucher của sàn · Rút từ 10.000đ";
    ctx.font = `700 22px ${FONT_FAMILY}`;
    const noteW = Math.min(innerW - 40, ctx.measureText(rateNote).width + 44);
    const noteY = cursorY + rewardBoxH - (isStory ? 92 : 66);
    drawRoundedRect(ctx, innerX + (innerW - noteW) / 2, noteY - 24, noteW, 48, 999);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.fillStyle = "#065f46";
    ctx.fillText(rateNote, innerX + innerW / 2, noteY + 1);
    ctx.restore();

    // Bottom 3 trust ticks inside white card
    const ticksY = mainCardY + mainCardH - (isStory ? 92 : 56);
    const perks = ["✓ Tiền mặt rút về bank", "✓ Không mất mã sàn", "✓ Miễn phí 100%"];
    ctx.save();
    ctx.font = `700 22px ${FONT_FAMILY}`;
    ctx.fillStyle = "#475569";
    ctx.textBaseline = "middle";
    const colW = innerW / 3;
    perks.forEach((p, idx) => {
      ctx.textAlign = idx === 0 ? "left" : idx === 1 ? "center" : "right";
      const tx = idx === 0 ? innerX : idx === 1 ? innerX + innerW / 2 : innerX + innerW;
      ctx.fillText(p, tx, ticksY, colW + 40);
    });
    ctx.restore();
  } else if (payload.kind === "withdrawal") {
    const safeBank = sanitizeBankNameForShare(payload.bankName);
    const isCompleted = payload.status === "completed";
    let cursorY = mainCardY + (isStory ? 110 : 62);

    // Verified Green Check Emblem
    ctx.save();
    const circleR = 48;
    const cx = width / 2;
    const cy = cursorY + circleR;
    ctx.beginPath();
    ctx.arc(cx, cy, circleR, 0, Math.PI * 2);
    ctx.fillStyle = isCompleted ? "#10b981" : "#f59e0b";
    ctx.fill();

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 8;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (isCompleted) {
      ctx.moveTo(cx - 20, cy + 2);
      ctx.lineTo(cx - 5, cy + 17);
      ctx.lineTo(cx + 22, cy - 14);
    } else {
      ctx.moveTo(cx, cy - 18);
      ctx.lineTo(cx, cy + 4);
      ctx.lineTo(cx + 15, cy + 14);
    }
    ctx.stroke();
    ctx.restore();

    cursorY += circleR * 2 + 44;

    // Heading
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = isCompleted ? "#065f46" : "#92400e";
    ctx.font = `800 28px ${FONT_FAMILY}`;
    ctx.fillText(
      payload.isTotalSummary
        ? "TỔNG TIỀN HOÀN ĐÃ RÚT VỀ NGÂN HÀNG"
        : isCompleted
          ? "RÚT TIỀN HOÀN THÀNH CÔNG"
          : "ĐÃ TẠO LỆNH RÚT TIỀN HOÀN",
      width / 2,
      cursorY
    );

    cursorY += 116;

    // Giant Amount
    const amtText = `+${formatShareVnd(payload.amount)}`;
    const amtSize = amtText.length > 11 ? 94 : 114;
    ctx.fillStyle = "#047857";
    ctx.font = `900 ${amtSize}px ${FONT_FAMILY}`;
    ctx.fillText(amtText, width / 2, cursorY);

    cursorY += 54;

    // Dotted receipt divider
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 10]);
    ctx.beginPath();
    ctx.moveTo(innerX, cursorY);
    ctx.lineTo(innerX + innerW, cursorY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    cursorY += 42;

    // Privacy-safe proof rows (NO account numbers / personal full name)
    const rows: [string, string][] = [
      ["Ngân hàng nhận", safeBank],
      ["Trạng thái", isCompleted ? "Đã chuyển khoản thành công" : "Đang xử lý chuyển khoản"],
      ["Nguồn tiền", "Hoàn tiền mua sắm DealHoàn"],
    ];
    if (payload.dateLabel) {
      rows.push(["Thời gian", payload.dateLabel]);
    }

    const rowGap = isStory ? 84 : 62;
    ctx.save();
    rows.forEach(([label, val], idx) => {
      const ry = cursorY + idx * rowGap;
      drawRoundedRect(ctx, innerX, ry, innerW, isStory ? 68 : 52, 16);
      ctx.fillStyle = idx % 2 === 0 ? "#f8fafc" : "#ffffff";
      ctx.fill();

      ctx.textBaseline = "middle";
      const midY = ry + (isStory ? 34 : 26);
      ctx.textAlign = "left";
      ctx.fillStyle = "#64748b";
      ctx.font = `600 23px ${FONT_FAMILY}`;
      ctx.fillText(label, innerX + 20, midY);

      ctx.textAlign = "right";
      ctx.fillStyle = idx === 1 && isCompleted ? "#059669" : "#0f172a";
      ctx.font = `800 23px ${FONT_FAMILY}`;
      ctx.fillText(val, innerX + innerW - 20, midY);
    });

    // Bottom trust strip inside withdrawal card for clean vertical balance
    const wTicksY = mainCardY + mainCardH - (isStory ? 96 : 48);
    const wPerks = ["✓ Tiền mặt rút về bank", "✓ Đối soát minh bạch", "✓ Rút từ 10.000đ"];
    ctx.font = `700 22px ${FONT_FAMILY}`;
    ctx.fillStyle = "#475569";
    ctx.textBaseline = "middle";
    const wColW = innerW / 3;
    wPerks.forEach((p, idx) => {
      ctx.textAlign = idx === 0 ? "left" : idx === 1 ? "center" : "right";
      const tx = idx === 0 ? innerX : idx === 1 ? innerX + innerW / 2 : innerX + innerW;
      ctx.fillText(p, tx, wTicksY, wColW + 40);
    });
    ctx.restore();
  } else {
    // Invite Card ("Mời bạn nhận 20k + hoàn tiền 4 sàn")
    const reward = Math.max(0, Math.round(payload.welcomeReward ?? welcomeReward));
    let cursorY = mainCardY + (isStory ? 110 : 62);

    // Balanced 2-line headline (no orphan single word)
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#172131";
    ctx.font = `900 42px ${FONT_FAMILY}`;
    const headLines = ["Mua sắm online đừng quên", "nhận lại tiền hoàn thật!"];
    headLines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, cursorY + idx * 54);
    });
    ctx.restore();

    cursorY += headLines.length * 54 + 28;

    // Gift highlight box
    const giftBoxH = isStory ? 340 : 250;
    ctx.save();
    const gGrad = ctx.createLinearGradient(innerX, cursorY, innerX + innerW, cursorY + giftBoxH);
    gGrad.addColorStop(0, "#fff4ec");
    gGrad.addColorStop(1, "#ffe4d3");
    drawRoundedRect(ctx, innerX, cursorY, innerW, giftBoxH, 28);
    ctx.fillStyle = gGrad;
    ctx.fill();
    ctx.strokeStyle = "#fdba74";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#9a3412";
    ctx.font = `800 24px ${FONT_FAMILY}`;
    ctx.fillText("TẶNG BẠN MỚI QUA MÃ QR NÀY", width / 2, cursorY + (isStory ? 84 : 58));

    ctx.fillStyle = "#e03a10";
    ctx.font = `900 108px ${FONT_FAMILY}`;
    ctx.fillText(`+${formatShareVnd(reward)}`, width / 2, cursorY + giftBoxH / 2 + 12);

    ctx.fillStyle = "#7c2d12";
    ctx.font = `700 22px ${FONT_FAMILY}`;
    ctx.fillText("Quà chào mừng khi đăng ký qua mã mời", width / 2, cursorY + giftBoxH - (isStory ? 56 : 40));
    ctx.restore();

    cursorY += giftBoxH + 34;

    // Optional personal social proof strip
    const saved = Math.max(0, Math.round(payload.totalSaved || 0));
    if (saved > 0) {
      ctx.save();
      drawRoundedRect(ctx, innerX, cursorY, innerW, 64, 18);
      ctx.fillStyle = "#ecfdf5";
      ctx.fill();
      ctx.strokeStyle = "#86efac";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = "#047857";
      ctx.font = `800 24px ${FONT_FAMILY}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`✓ Mình đã nhận hoàn ${formatShareVnd(saved)} từ DealHoàn`, width / 2, cursorY + 33);
      ctx.restore();
      cursorY += 90;
    }

    // 3 clear bullets
    const bullets = [
      "Hỗ trợ cả 4 sàn: Shopee · ShopeeFood · TikTok · Lazada",
      "Giữ nguyên 100% mã giảm giá & Freeship của sàn",
      "Rút tiền mặt thẳng về tài khoản ngân hàng từ 10.000đ",
    ];
    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const rowH = isStory ? 66 : 50;
    bullets.forEach((b, idx) => {
      const by = cursorY + idx * rowH + 16;
      // Orange check dot
      ctx.beginPath();
      ctx.arc(innerX + 16, by, 14, 0, Math.PI * 2);
      ctx.fillStyle = "#fa4b23";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = `900 18px ${FONT_FAMILY}`;
      ctx.textAlign = "center";
      ctx.fillText("✓", innerX + 16, by + 1);

      ctx.textAlign = "left";
      ctx.fillStyle = "#334155";
      ctx.font = `700 23px ${FONT_FAMILY}`;
      ctx.fillText(b, innerX + 44, by + 1);
    });
    ctx.restore();
  }

  // 5. Viral QR Footer
  drawQrFooter(
    ctx,
    targetUrl,
    displayUrl,
    refCode,
    welcomeReward,
    padX,
    footerY,
    cardW
  );

  // Convert canvas to PNG Blob + Data URL
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Không thể xuất ảnh PNG."));
    }, "image/png");
  });
  const dataUrl = canvas.toDataURL("image/png");

  return { blob, dataUrl, width, height };
}
