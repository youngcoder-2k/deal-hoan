import { NextRequest, NextResponse } from "next/server";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

const MEDIA_BUCKET = "site-media";
const MAX_IMAGE_BYTES = 4.5 * 1024 * 1024; // 4.5MB
const ALLOWED_EXT = new Set(["png", "jpg", "jpeg", "webp"]);
const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

export async function POST(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Chỉ quản trị viên mới có quyền tải ảnh lên." }, { status: 403 });
    }

    const db = getSupabaseAdminClient();
    if (!db) {
      return NextResponse.json({ error: "Chưa kết nối Supabase Storage." }, { status: 500 });
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Thiếu file ảnh." }, { status: 400 });
    }

    const baseName = (file.name || "voucher.jpg").split(/[\\/]/).pop() || "voucher.jpg";
    const ext = (baseName.split(".").pop() || "").toLowerCase();
    if (!ALLOWED_EXT.has(ext)) {
      return NextResponse.json({ error: "Chỉ hỗ trợ ảnh .png, .jpg, .jpeg, .webp." }, { status: 400 });
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: "Ảnh tối đa 4.5MB." }, { status: 400 });
    }

    // Đảm bảo bucket public tồn tại
    const { data: existing } = await db.storage.getBucket(MEDIA_BUCKET);
    if (!existing) {
      const { error: createErr } = await db.storage.createBucket(MEDIA_BUCKET, {
        public: true,
        fileSizeLimit: 8 * 1024 * 1024,
        allowedMimeTypes: ["image/png", "image/jpeg", "image/webp"],
      });
      if (createErr && !/already exists/i.test(createErr.message || "")) {
        return NextResponse.json({ error: createErr.message }, { status: 500 });
      }
    }

    const objectPath = `facebook-vouchers/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const buf = Buffer.from(await file.arrayBuffer());
    const { error: uploadErr } = await db.storage.from(MEDIA_BUCKET).upload(objectPath, buf, {
      contentType: EXT_TO_MIME[ext] || "image/jpeg",
      cacheControl: "31536000",
      upsert: false,
    });

    if (uploadErr) {
      return NextResponse.json({ error: uploadErr.message || "Tải ảnh thất bại." }, { status: 500 });
    }

    const { data: pub } = db.storage.from(MEDIA_BUCKET).getPublicUrl(objectPath);
    return NextResponse.json({
      success: true,
      url: pub.publicUrl,
      path: objectPath,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Lỗi tải ảnh.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
