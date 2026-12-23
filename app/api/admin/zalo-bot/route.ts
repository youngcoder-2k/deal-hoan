import { NextRequest, NextResponse } from "next/server";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import {
  buildZaloScheduleMessage,
  deleteZaloBotWebhook,
  getCanonicalZaloWebhookUrl,
  getZaloBotSettings,
  mergeKnownChats,
  normalizeZaloBotSettings,
  pollZaloBotUpdates,
  publishZaloVoucherDigest,
  registerZaloBotWebhook,
  saveZaloBotSettings,
  toPublicZaloBotSettings,
  verifyZaloBotToken,
  type ZaloBotSettings,
  type ZaloKnownChat,
} from "@/lib/social/zalo-bot";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json(
        { error: "Chỉ quản trị viên mới có quyền truy cập." },
        { status: 403 }
      );
    }

    const current = await getZaloBotSettings();
    // Ensure a persistent webhookSecret exists so Admin UI shows a stable secret to copy/register
    const settings = current.updatedAt
      ? current
      : await saveZaloBotSettings({ webhookSecret: current.webhookSecret }, auth.user?.email || "admin").catch(
          () => current
        );

    return NextResponse.json({
      success: true,
      zalo: toPublicZaloBotSettings(settings),
      webhookUrl: getCanonicalZaloWebhookUrl(),
      preview: buildZaloScheduleMessage(settings),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Lỗi tải cấu hình Zalo Bot.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json(
        { error: "Chỉ quản trị viên mới có quyền thao tác." },
        { status: 403 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      action?:
        | "save"
        | "verify"
        | "setup_webhook"
        | "delete_webhook"
        | "discover_chats"
        | "send_now"
        | "preview";
      settings?: Partial<ZaloBotSettings>;
    };

    const action = body.action || "save";
    const adminEmail = auth.user?.email || "admin";
    const current = await getZaloBotSettings();
    const mergedDraft = normalizeZaloBotSettings(body.settings, current);
    const webhookUrl = getCanonicalZaloWebhookUrl();

    if (action === "preview") {
      return NextResponse.json({
        success: true,
        preview: buildZaloScheduleMessage(mergedDraft),
      });
    }

    if (action === "verify") {
      const check = await verifyZaloBotToken({ botToken: mergedDraft.botToken });
      if (!check.ok) {
        return NextResponse.json({ success: false, error: check.error }, { status: 400 });
      }
      const saved = await saveZaloBotSettings(
        {
          ...body.settings,
          botName: check.botName || mergedDraft.botName,
        },
        adminEmail
      );
      return NextResponse.json({
        success: true,
        botName: check.botName,
        zalo: toPublicZaloBotSettings(saved),
        webhookUrl,
        preview: buildZaloScheduleMessage(saved),
        message: `Đã kết nối "${check.botName}" thành công!`,
      });
    }

    if (action === "setup_webhook") {
      if (!mergedDraft.botToken) {
        return NextResponse.json(
          { success: false, error: "Hãy nhập Bot Token trước khi gắn Webhook." },
          { status: 400 }
        );
      }
      const savedFirst = await saveZaloBotSettings(
        {
          ...body.settings,
          webhookSecret: mergedDraft.webhookSecret,
        },
        adminEmail
      );
      const reg = await registerZaloBotWebhook({
        botToken: savedFirst.botToken,
        url: webhookUrl,
        secretToken: savedFirst.webhookSecret,
      });
      if (!reg.ok) {
        return NextResponse.json(
          { success: false, error: reg.error || "Đăng ký Webhook thất bại." },
          { status: 400 }
        );
      }
      const saved = await saveZaloBotSettings({ webhookConfigured: true }, adminEmail);
      return NextResponse.json({
        success: true,
        zalo: toPublicZaloBotSettings(saved),
        webhookUrl,
        preview: buildZaloScheduleMessage(saved),
        message:
          "Đã gắn Webhook tự động! Giờ bạn chỉ cần nhắn @Bot Deal Hoàn trong nhóm Zalo để lấy ID nhóm.",
      });
    }

    if (action === "delete_webhook") {
      if (!mergedDraft.botToken) {
        return NextResponse.json(
          { success: false, error: "Chưa có Bot Token." },
          { status: 400 }
        );
      }
      const del = await deleteZaloBotWebhook({ botToken: mergedDraft.botToken });
      if (!del.ok) {
        return NextResponse.json(
          { success: false, error: del.error || "Xóa Webhook thất bại." },
          { status: 400 }
        );
      }
      const saved = await saveZaloBotSettings({ webhookConfigured: false }, adminEmail);
      return NextResponse.json({
        success: true,
        zalo: toPublicZaloBotSettings(saved),
        webhookUrl,
        message: "Đã gỡ Webhook (có thể dùng chế độ Dò ID nhóm trực tiếp).",
      });
    }

    if (action === "discover_chats") {
      const savedBefore = await saveZaloBotSettings(body.settings || {}, adminEmail);
      if (!savedBefore.botToken) {
        return NextResponse.json(
          { success: false, error: "Hãy nhập Bot Token trước." },
          { status: 400 }
        );
      }

      // If webhook is already configured, Zalo blocks getUpdates — inspect knownChats already captured by webhook
      if (savedBefore.webhookConfigured) {
        const groupChat = savedBefore.knownChats.find((c) => c.chatType === "GROUP");
        if (groupChat && !savedBefore.chatId) {
          const updated = await saveZaloBotSettings({ chatId: groupChat.id }, adminEmail);
          return NextResponse.json({
            success: true,
            zalo: toPublicZaloBotSettings(updated),
            webhookUrl,
            message: `Đã tự động điền ID nhóm: ${groupChat.id}`,
          });
        }
        return NextResponse.json({
          success: true,
          zalo: toPublicZaloBotSettings(savedBefore),
          webhookUrl,
          message:
            savedBefore.knownChats.length > 0
              ? `Đang có ${savedBefore.knownChats.length} cuộc trò chuyện đã nhận qua Webhook — bấm chọn bên dưới.`
              : "Chưa thấy tin nhắn mới từ Webhook. Hãy vào nhóm Zalo nhắn @Bot Deal Hoàn /ketnoi rồi bấm kiểm tra lại!",
        });
      }

      // Poll getUpdates when webhook is not enabled
      const polled = await pollZaloBotUpdates({
        botToken: savedBefore.botToken,
        timeoutSec: 2,
      });

      if (!polled.ok) {
        const hint = /webhook/i.test(polled.error || "")
          ? " (Bot đang gắn Webhook — hãy nhắn @Bot Deal Hoàn /ketnoi trong nhóm để tự bắt ID)"
          : "";
        return NextResponse.json(
          { success: false, error: `${polled.error || "Không dò được tin nhắn."}${hint}` },
          { status: 400 }
        );
      }

      const incomingChats: ZaloKnownChat[] = polled.messages.map((m) => ({
        id: m.chatId,
        chatType: m.chatType,
        lastSender: m.senderName,
        lastText: m.text,
        lastSeenAt: m.dateIso,
      }));
      const mergedChats = mergeKnownChats(savedBefore.knownChats, incomingChats);
      const firstGroup = mergedChats.find((c) => c.chatType === "GROUP");
      const autoChatId = savedBefore.chatId || firstGroup?.id || mergedChats[0]?.id || "";

      const saved = await saveZaloBotSettings(
        {
          knownChats: mergedChats,
          chatId: autoChatId,
        },
        adminEmail
      );

      return NextResponse.json({
        success: true,
        zalo: toPublicZaloBotSettings(saved),
        webhookUrl,
        message:
          incomingChats.length > 0
            ? `Đã tìm thấy ${incomingChats.length} tin nhắn mới${autoChatId ? ` — ID: ${autoChatId}` : ""}!`
            : mergedChats.length > 0
              ? "Không có tin mới hơn. Bạn có thể chọn từ danh sách đã dò bên dưới."
              : "Chưa thấy tin nhắn nào. Hãy thêm Bot vào nhóm Zalo rồi nhắn @Bot Deal Hoàn alo, sau đó bấm Dò ID nhóm lại ngay!",
      });
    }

    if (action === "send_now") {
      const savedBefore = await saveZaloBotSettings(body.settings || {}, adminEmail);
      const res = await publishZaloVoucherDigest({
        settings: savedBefore,
        mode: "manual",
        slotKey: `manual_${Date.now()}`,
        actorType: "admin",
        actorId: adminEmail,
      });
      if (!res.success) {
        return NextResponse.json(
          {
            success: false,
            error: res.error || "Gửi tin Zalo thất bại.",
            zalo: toPublicZaloBotSettings(res.updatedSettings || savedBefore),
            webhookUrl,
          },
          { status: 400 }
        );
      }
      const finalSettings = res.updatedSettings || savedBefore;
      return NextResponse.json({
        success: true,
        messageId: res.messageId,
        imageUrl: res.imageUrl || null,
        zalo: toPublicZaloBotSettings(finalSettings),
        webhookUrl,
        preview: res.text || buildZaloScheduleMessage(finalSettings),
        message: res.imageUrl
          ? "Đã gửi thông báo mã kèm ảnh vào nhóm Zalo thành công!"
          : "Đã gửi thông báo mã giảm giá vào nhóm Zalo thành công!",
      });
    }

    // Default: action === "save"
    let botName = mergedDraft.botName;
    const incomingToken =
      typeof body.settings?.botToken === "string" ? body.settings.botToken.trim() : "";
    if (mergedDraft.botToken && (incomingToken || !botName || botName === "Bot Deal Hoàn")) {
      const check = await verifyZaloBotToken({ botToken: mergedDraft.botToken });
      if (check.ok && check.botName) {
        botName = check.botName;
      }
    }

    const saved = await saveZaloBotSettings(
      {
        ...body.settings,
        botName,
      },
      adminEmail
    );

    return NextResponse.json({
      success: true,
      zalo: toPublicZaloBotSettings(saved),
      webhookUrl,
      preview: buildZaloScheduleMessage(saved),
      message: "Đã lưu cấu hình Zalo Bot!",
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Lỗi xử lý cấu hình Zalo Bot.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
