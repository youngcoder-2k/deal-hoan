import { NextRequest, NextResponse } from "next/server";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import {
  buildFacebookPostContent,
  fetchLiveVoucherBundleForFacebook,
  generateFacebookPostWithAi,
  getFacebookAutoPostSettings,
  isSafeHttpUrl,
  normalizeFacebookSettings,
  publishFacebookVoucherPost,
  saveFacebookAutoPostSettings,
  toPublicFacebookSettings,
  verifyFacebookPageCredentials,
  type FacebookAutoPostSettings,
} from "@/lib/social/facebook-autopost";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Chỉ quản trị viên mới có quyền truy cập." }, { status: 403 });
    }

    const settings = await getFacebookAutoPostSettings();
    const liveBundle = settings.includeLiveVouchers
      ? await fetchLiveVoucherBundleForFacebook()
      : { highlights: [], imageUrl: null };
    const preview = buildFacebookPostContent(settings, {
      liveHighlights: liveBundle.highlights,
    });
    return NextResponse.json({
      success: true,
      facebook: toPublicFacebookSettings(settings),
      preview,
      liveImageUrl: liveBundle.imageUrl,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Lỗi tải cấu hình Facebook.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Chỉ quản trị viên mới có quyền thao tác." }, { status: 403 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      action?: "save" | "verify" | "post_now" | "preview" | "generate_ai";
      settings?: Partial<FacebookAutoPostSettings>;
    };

    const action = body.action || "save";
    const adminEmail = auth.user?.email || "admin";
    const current = await getFacebookAutoPostSettings();
    const mergedDraft = normalizeFacebookSettings(body.settings, current);

    if (action === "preview") {
      const liveBundle = mergedDraft.includeLiveVouchers
        ? await fetchLiveVoucherBundleForFacebook()
        : { highlights: [], imageUrl: null };
      return NextResponse.json({
        success: true,
        preview: buildFacebookPostContent(mergedDraft, {
          liveHighlights: liveBundle.highlights,
        }),
        liveImageUrl: liveBundle.imageUrl,
      });
    }

    if (action === "generate_ai") {
      const liveBundle = mergedDraft.includeLiveVouchers
        ? await fetchLiveVoucherBundleForFacebook()
        : { highlights: [], imageUrl: null };
      const aiRes = await generateFacebookPostWithAi(
        {
          ...mergedDraft,
          useAiCopy: true,
        },
        { liveHighlights: liveBundle.highlights }
      );
      return NextResponse.json({
        success: true,
        preview: {
          caption: aiRes.caption,
          firstComment: aiRes.firstComment,
        },
        liveImageUrl: liveBundle.imageUrl,
        generatedBy: aiRes.generatedBy,
      });
    }

    if (action === "verify") {
      if (mergedDraft.publishMode === "make_webhook") {
        if (!isSafeHttpUrl(mergedDraft.webhookUrl)) {
          return NextResponse.json(
            { success: false, error: "Webhook URL phải là địa chỉ https:// công khai hợp lệ (ví dụ https://hook.eu2.make.com/...)." },
            { status: 400 }
          );
        }
        const saved = await saveFacebookAutoPostSettings(body.settings || {}, adminEmail);
        return NextResponse.json({
          success: true,
          facebook: toPublicFacebookSettings(saved),
          preview: buildFacebookPostContent(saved),
          message: "Đã lưu Make Webhook URL! Khi Make đang bật lắng nghe (Run once / ON), bấm 'Đăng ngay' để gửi bài thật.",
        });
      }

      const check = await verifyFacebookPageCredentials({
        pageId: mergedDraft.pageId,
        accessToken: mergedDraft.accessToken,
      });
      if (!check.ok) {
        return NextResponse.json({ success: false, error: check.error }, { status: 400 });
      }
      const saved = await saveFacebookAutoPostSettings(
        {
          ...body.settings,
          pageName: check.pageName || mergedDraft.pageName,
        },
        adminEmail
      );
      return NextResponse.json({
        success: true,
        pageName: check.pageName,
        facebook: toPublicFacebookSettings(saved),
        preview: buildFacebookPostContent(saved),
        message: `Đã kết nối Fanpage "${check.pageName}" thành công!`,
      });
    }

    if (action === "post_now") {
      // Lưu nháp trước rồi đăng ngay
      const savedBeforePost = await saveFacebookAutoPostSettings(body.settings || {}, adminEmail);
      const res = await publishFacebookVoucherPost({
        settings: savedBeforePost,
        slotKey: `manual_${Date.now()}`,
        actorType: "admin",
        actorId: adminEmail,
      });
      if (!res.success) {
        return NextResponse.json(
          {
            success: false,
            error: res.error || "Đăng bài Facebook thất bại.",
            facebook: toPublicFacebookSettings(res.updatedSettings || savedBeforePost),
          },
          { status: 400 }
        );
      }
      const finalSettings = res.updatedSettings || savedBeforePost;
      return NextResponse.json({
        success: true,
        postId: res.postId,
        commentId: res.commentId,
        permalinkUrl: res.permalinkUrl,
        generatedBy: res.generatedBy || "template",
        facebook: toPublicFacebookSettings(finalSettings),
        preview: {
          caption: res.caption || buildFacebookPostContent(finalSettings).caption,
          firstComment: res.firstComment ?? buildFacebookPostContent(finalSettings).firstComment,
        },
        message:
          finalSettings.publishMode === "make_webhook"
            ? `Đã gửi bài (${res.generatedBy === "ai" ? "AI" : "mẫu"}) sang Make.com để đăng công khai!`
            : res.commentId
              ? `Đã đăng bài (${res.generatedBy === "ai" ? "AI" : "mẫu"}) & tự thả comment 1!`
              : `Đã đăng bài (${res.generatedBy === "ai" ? "AI" : "mẫu"}) lên Fanpage!`,
      });
    }

    // Default: action === "save"
    let pageName = mergedDraft.pageName;
    const incomingToken = typeof body.settings?.accessToken === "string" ? body.settings.accessToken.trim() : "";
    if (
      mergedDraft.publishMode !== "make_webhook" &&
      mergedDraft.pageId &&
      mergedDraft.accessToken &&
      (incomingToken || !pageName)
    ) {
      const check = await verifyFacebookPageCredentials({
        pageId: mergedDraft.pageId,
        accessToken: mergedDraft.accessToken,
      });
      if (check.ok && check.pageName) {
        pageName = check.pageName;
      }
    }

    const saved = await saveFacebookAutoPostSettings(
      {
        ...body.settings,
        pageName,
      },
      adminEmail
    );

    return NextResponse.json({
      success: true,
      facebook: toPublicFacebookSettings(saved),
      preview: buildFacebookPostContent(saved),
      message: "Đã lưu cấu hình tự động đăng Facebook!",
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Lỗi xử lý cấu hình Facebook.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
