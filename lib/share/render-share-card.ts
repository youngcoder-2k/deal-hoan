"use client";

import QRCode from "qrcode";
import {
  buildShareTargetUrl,
  formatShareVnd,
  sanitizeBankNameForShare,
  type ShareCardUserContext,
  type WithdrawalSharePayload,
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
          let last = lines[maxLines - 1];
          while (last.length > 3 && ctx.measureText(`${last}…`).width > maxWidth) {
            last = last.slice(0, -1).trimEnd();
          }
          lines[maxLines - 1] = `${last}…`;
          return lines;
        }
        current = word;
      } else {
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
        ctx.fillRect(rx, ry, cell + 0.35, cell + 0.35);
      }
    }
  }
  ctx.restore();
}

/**
 * Renders the sleek vertical 2:3 (1080x1620) DealHoàn Withdrawal Proof PNG card
 * with emerald fintech theme, privacy-safe payout rows, and scannable personal referral QR.
 */
export async function renderWithdrawalShareCardBlob(
  payload: WithdrawalSharePayload,
  userCtx: ShareCardUserContext
): Promise<{ blob: Blob; dataUrl: string; width: number; height: number }> {
  await waitForFonts();
  const logo = await loadBrandMark();

  const { url: targetUrl, displayUrl, refCode } = buildShareTargetUrl(userCtx);
  const welcomeReward = Math.max(0, Math.round(userCtx.welcomeReward ?? 20000));
  const isCompleted = payload.status === "completed";
  const safeBank = sanitizeBankNameForShare(payload.bankName);

  const rows: [string, string][] = [
    ["Ngân hàng nhận", safeBank],
    ["Trạng thái", isCompleted ? "Đã chuyển khoản thành công" : "Đang xử lý chuyển khoản"],
    ["Nguồn tiền", "Hoàn tiền mua sắm DealHoàn"],
  ];
  if (payload.dateLabel) {
    rows.push(["Thời gian", payload.dateLabel]);
  }

  const width = 1080;
  const height = 1620;
  const padX = 48;
  const cardW = width - padX * 2;
  const eyebrowY = 102;
  const topOffset = 158;
  const iconSize = 70;
  const mainCardY = topOffset + 104;

  const bottomMargin = 48;
  const footerH = 296;
  const footerGap = 28;
  const footerY = height - bottomMargin - footerH;
  const mainCardBottom = footerY - footerGap;
  const mainCardH = mainCardBottom - mainCardY;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Trình duyệt không hỗ trợ tạo ảnh Canvas.");
  }

  // 1. Emerald mint studio backdrop
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, "#ecfdf5");
  bg.addColorStop(0.5, "#d1fae5");
  bg.addColorStop(1, "#f0fdf4");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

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

  // 2. Top eyebrow label
  ctx.save();
  ctx.font = `700 22px ${FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#065f46";
  ctx.fillText("MẸO MUA SẮM HOÀN TIỀN THẬT · DEALHOAN.COM", width / 2, eyebrowY);
  ctx.restore();

  // 3. Top Brand Header
  ctx.save();
  if (logo) {
    drawRoundedRect(ctx, padX, topOffset, iconSize, iconSize, 18);
    ctx.clip();
    ctx.drawImage(logo, padX, topOffset, iconSize, iconSize);
  } else {
    drawRoundedRect(ctx, padX, topOffset, iconSize, iconSize, 18);
    ctx.fillStyle = "#fa4b23";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 34px ${FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Đ", padX + iconSize / 2, topOffset + iconSize / 2 + 2);
  }
  ctx.restore();

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#172131";
  ctx.font = `900 39px ${FONT_FAMILY}`;
  ctx.fillText("DealHoàn", padX + iconSize + 18, topOffset + 37);

  ctx.fillStyle = "#647082";
  ctx.font = `600 21px ${FONT_FAMILY}`;
  ctx.fillText("Săn deal · Hoàn tiền thật", padX + iconSize + 18, topOffset + 65);

  const badgeText = isCompleted ? "✓ ĐÃ CHUYỂN KHOẢN" : "ĐANG XỬ LÝ RÚT TIỀN";
  ctx.font = `800 20px ${FONT_FAMILY}`;
  const pillW = ctx.measureText(badgeText).width + 36;
  const pillH = 44;
  const pillX = width - padX - pillW;
  const pillY = topOffset + 13;
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 999);
  ctx.fillStyle = isCompleted ? "#059669" : "#d97706";
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(badgeText, pillX + pillW / 2, pillY + pillH / 2 + 1);
  ctx.restore();

  // 4. Center White Verified Payout Card
  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.08)";
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 16;
  drawRoundedRect(ctx, padX, mainCardY, cardW, mainCardH, 38);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, padX, mainCardY, cardW, mainCardH, 38);
  ctx.strokeStyle = "rgba(5, 150, 105, 0.16)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  const innerX = padX + 46;
  const innerW = cardW - 92;
  let cursorY = mainCardY + 76;

  // Verified check icon
  ctx.save();
  const circleR = 50;
  const cx = width / 2;
  const cy = cursorY + circleR;
  ctx.beginPath();
  ctx.arc(cx, cy, circleR, 0, Math.PI * 2);
  ctx.fillStyle = isCompleted ? "#10b981" : "#f59e0b";
  ctx.fill();

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 8.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  if (isCompleted) {
    ctx.moveTo(cx - 21, cy + 2);
    ctx.lineTo(cx - 5, cy + 18);
    ctx.lineTo(cx + 23, cy - 15);
  } else {
    ctx.moveTo(cx, cy - 18);
    ctx.lineTo(cx, cy + 4);
    ctx.lineTo(cx + 15, cy + 14);
  }
  ctx.stroke();
  ctx.restore();

  cursorY += circleR * 2 + 52;

  // Heading & Giant Amount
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

  cursorY += 126;

  const amtText = `+${formatShareVnd(payload.amount)}`;
  const amtSize = amtText.length > 11 ? 98 : 120;
  ctx.fillStyle = "#047857";
  ctx.font = `900 ${amtSize}px ${FONT_FAMILY}`;
  ctx.fillText(amtText, width / 2, cursorY);

  cursorY += 58;

  // Dotted receipt divider
  const dividerY = cursorY;
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(innerX, dividerY);
  ctx.lineTo(innerX + innerW, dividerY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Privacy-safe payout rows centered gracefully between divider and trust strip
  const wTicksY = mainCardBottom - 64;
  const rowHeight = rows.length >= 4 ? 76 : 84;
  const rowGap = rows.length >= 4 ? 18 : 24;
  const rowStep = rowHeight + rowGap;
  const rowsBlockH = rows.length * rowHeight + (rows.length - 1) * rowGap;
  const availableMidH = wTicksY - 34 - dividerY;
  const rowsStartY = dividerY + Math.round((availableMidH - rowsBlockH) / 2);

  ctx.save();
  rows.forEach(([label, val], idx) => {
    const ry = rowsStartY + idx * rowStep;
    drawRoundedRect(ctx, innerX, ry, innerW, rowHeight, 18);
    ctx.fillStyle = idx % 2 === 0 ? "#f8fafc" : "#ffffff";
    ctx.fill();

    ctx.textBaseline = "middle";
    const midY = ry + rowHeight / 2;
    ctx.textAlign = "left";
    ctx.fillStyle = "#64748b";
    ctx.font = `600 24px ${FONT_FAMILY}`;
    ctx.fillText(label, innerX + 22, midY);

    ctx.textAlign = "right";
    ctx.fillStyle = idx === 1 && isCompleted ? "#059669" : "#0f172a";
    ctx.font = `800 24px ${FONT_FAMILY}`;
    ctx.fillText(val, innerX + innerW - 22, midY);
  });

  // Trust strip inside bottom of white card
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

  // 5. Dark Slate Viral QR Footer
  ctx.save();
  const grad = ctx.createLinearGradient(padX, footerY, padX + cardW, footerY + footerH);
  grad.addColorStop(0, "#151e2e");
  grad.addColorStop(1, "#222f46");
  drawRoundedRect(ctx, padX, footerY, cardW, footerH, 34);
  ctx.fillStyle = grad;
  ctx.fill();

  const qrSize = 232;
  const qrX = padX + 32;
  const qrY = footerY + (footerH - qrSize) / 2;
  drawQrCode(ctx, targetUrl, qrX, qrY, qrSize);

  const textX = qrX + qrSize + 34;
  const textMaxW = padX + cardW - textX - 28;

  const tagText = refCode
    ? `QUÀ CHÀO MỪNG +${formatShareVnd(welcomeReward)}`
    : "KIỂM TRA TIỀN HOÀN MIỄN PHÍ";

  ctx.font = `800 26px ${FONT_FAMILY}`;
  const ctaLines = wrapTextLines(
    ctx,
    refCode
      ? "Quét QR để nhận hoàn tiền & quà tặng bạn mới"
      : "Quét QR để kiểm tra tiền hoàn trước khi mua",
    textMaxW,
    2
  );
  const isSingleLineCta = ctaLines.length <= 1;

  const tagY = isSingleLineCta ? (refCode ? qrY + 14 : qrY + 30) : qrY + 6;
  ctx.font = `800 20px ${FONT_FAMILY}`;
  const tagW = Math.min(textMaxW, ctx.measureText(tagText).width + 32);
  drawRoundedRect(ctx, textX, tagY, tagW, 40, 999);
  ctx.fillStyle = "rgba(250, 75, 35, 0.22)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 138, 92, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#ff9d76";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(tagText, textX + 16, tagY + 21);

  ctx.fillStyle = "#ffffff";
  ctx.font = `800 26px ${FONT_FAMILY}`;
  ctx.textBaseline = "alphabetic";
  const ctaStartY = isSingleLineCta ? (refCode ? qrY + 104 : qrY + 122) : qrY + 88;
  ctaLines.forEach((line, idx) => {
    ctx.fillText(line, textX, ctaStartY + idx * 35);
  });

  const urlPillY = isSingleLineCta
    ? (refCode ? qrY + 130 : qrY + 150)
    : (refCode ? qrY + 146 : qrY + 158);
  const urlPillH = 46;
  ctx.font = `700 22px ${FONT_FAMILY}`;
  const urlW = Math.min(textMaxW, ctx.measureText(displayUrl).width + 32);
  drawRoundedRect(ctx, textX, urlPillY, urlW, urlPillH, 12);
  ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
  ctx.fill();
  ctx.fillStyle = "#fde68a";
  ctx.textBaseline = "middle";
  ctx.fillText(displayUrl, textX + 16, urlPillY + urlPillH / 2 + 1);

  if (refCode) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    ctx.font = `600 19px ${FONT_FAMILY}`;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(`Mã giới thiệu: ${refCode}`, textX + 2, isSingleLineCta ? qrY + 214 : qrY + qrSize - 4);
  }
  ctx.restore();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Không thể xuất ảnh PNG."));
    }, "image/png");
  });
  const dataUrl = canvas.toDataURL("image/png");

  return { blob, dataUrl, width, height };
}
