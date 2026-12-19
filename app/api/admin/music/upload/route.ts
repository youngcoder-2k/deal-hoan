import { NextRequest, NextResponse } from "next/server";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import { logAuditEvent } from "@/lib/audit/logger";

export const dynamic = "force-dynamic";

const AUDIO_BUCKET = "site-audio";
const MAX_AUDIO_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_DIRECT_BODY_BYTES = 4.5 * 1024 * 1024; // 4.5 MB (Vercel serverless fallback)

const ALLOWED_EXTENSIONS = new Set(["mp3", "m4a", "ogg", "wav", "webm", "aac"]);
const EXT_TO_MIME: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  wav: "audio/wav",
  webm: "audio/webm",
  aac: "audio/aac",
};

function sanitizeAudioFilename(rawName: string): {
  ext: string;
  objectPath: string;
  suggestedTitle: string;
} | null {
  const base = rawName.split(/[\\/]/).pop() || "";
  const dotIdx = base.lastIndexOf(".");
  if (dotIdx <= 0) return null;

  const rawStem = base.slice(0, dotIdx);
  const ext = base.slice(dotIdx + 1).toLowerCase().trim();
  if (!ALLOWED_EXTENSIONS.has(ext)) return null;

  const asciiSlug = rawStem
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "track";

  const suggestedTitle = rawStem
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100) || "Nhạc nền mới";

  const uniquePrefix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    ext,
    objectPath: `custom/${uniquePrefix}-${asciiSlug}.${ext}`,
    suggestedTitle,
  };
}

async function ensurePublicAudioBucket(
  db: NonNullable<ReturnType<typeof getSupabaseAdminClient>>
): Promise<string | null> {
  const { data: existing, error: getErr } = await db.storage.getBucket(AUDIO_BUCKET);
  if (!getErr && existing) {
    if (!existing.public) {
      await db.storage.updateBucket(AUDIO_BUCKET, { public: true }).catch(() => {});
    }
    return null;
  }

  const { error: createErr } = await db.storage.createBucket(AUDIO_BUCKET, {
    public: true,
    fileSizeLimit: MAX_AUDIO_SIZE_BYTES,
    allowedMimeTypes: [
      "audio/mpeg",
      "audio/mp3",
      "audio/mp4",
      "audio/x-m4a",
      "audio/ogg",
      "audio/wav",
      "audio/x-wav",
      "audio/webm",
      "audio/aac",
    ],
  });

  if (createErr && !/already exists/i.test(createErr.message || "")) {
    return createErr.message || "Không thể khởi tạo kho lưu trữ nhạc trên Supabase Storage.";
  }

  return null;
}

/**
 * POST /api/admin/music/upload
 * - JSON mode (`application/json`): cấp Signed Upload URL để trình duyệt upload trực tiếp file nhạc (tối đa 15MB) lên Supabase Storage.
 * - FormData mode (`multipart/form-data`): fallback upload trực tiếp qua server cho file <= 4.5MB.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json(
        { error: "Chỉ quản trị viên mới có quyền tải bài hát lên." },
        { status: 403 }
      );
    }

    const db = getSupabaseAdminClient();
    if (!db) {
      return NextResponse.json(
        { error: "Chưa kết nối Supabase Storage (thiếu service role key)." },
        { status: 500 }
      );
    }

    const bucketErr = await ensurePublicAudioBucket(db);
    if (bucketErr) {
      return NextResponse.json({ error: bucketErr }, { status: 500 });
    }

    const adminEmail = auth.user?.email || "admin";
    const contentTypeHeader = (request.headers.get("content-type") || "").toLowerCase();

    // 1. JSON mode -> tạo Signed Upload URL (không bị giới hạn 4.5MB của Vercel)
    if (contentTypeHeader.includes("application/json")) {
      const body = await request.json().catch(() => ({}));
      const rawFilename = String(body.filename || "").trim();
      const size = Number(body.size || 0);

      const parsed = sanitizeAudioFilename(rawFilename);
      if (!parsed) {
        return NextResponse.json(
          { error: "Định dạng file không hỗ trợ. Chỉ nhận .mp3, .m4a, .ogg, .wav, .aac, .webm." },
          { status: 400 }
        );
      }

      if (Number.isFinite(size) && size > MAX_AUDIO_SIZE_BYTES) {
        return NextResponse.json(
          { error: "File nhạc vượt quá giới hạn 15MB. Vui lòng nén về 96–128 kbps rồi thử lại." },
          { status: 400 }
        );
      }

      const { data: signed, error: signErr } = await db.storage
        .from(AUDIO_BUCKET)
        .createSignedUploadUrl(parsed.objectPath);

      if (signErr || !signed?.signedUrl) {
        return NextResponse.json(
          { error: signErr?.message || "Không thể tạo liên kết tải file lên Supabase Storage." },
          { status: 500 }
        );
      }

      const { data: pub } = db.storage.from(AUDIO_BUCKET).getPublicUrl(parsed.objectPath);

      void logAuditEvent({
        category: "settings",
        action: "admin_upload_music_signed_url",
        status: "success",
        actorType: "admin",
        actorId: adminEmail,
        targetType: "music_track",
        targetId: parsed.objectPath,
        summary: `Cấp link tải bài hát "${parsed.suggestedTitle}" lên Supabase Storage`,
        metadata: { filename: rawFilename, size, ext: parsed.ext },
      });

      return NextResponse.json({
        success: true,
        signedUrl: signed.signedUrl,
        token: signed.token,
        path: parsed.objectPath,
        publicUrl: pub.publicUrl,
        contentType: EXT_TO_MIME[parsed.ext] || "audio/mpeg",
        suggestedTitle: parsed.suggestedTitle,
      });
    }

    // 2. Multipart FormData fallback (file <= 4.5MB)
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Thiếu file âm thanh để tải lên." }, { status: 400 });
    }

    const parsed = sanitizeAudioFilename(file.name || "track.mp3");
    if (!parsed) {
      return NextResponse.json(
        { error: "Định dạng file không hỗ trợ. Chỉ nhận .mp3, .m4a, .ogg, .wav, .aac, .webm." },
        { status: 400 }
      );
    }

    if (file.size > MAX_DIRECT_BODY_BYTES) {
      return NextResponse.json(
        { error: "File quá lớn cho chế độ tải trực tiếp qua server (> 4.5MB)." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const mime = EXT_TO_MIME[parsed.ext] || file.type || "audio/mpeg";
    const { error: uploadErr } = await db.storage
      .from(AUDIO_BUCKET)
      .upload(parsed.objectPath, Buffer.from(arrayBuffer), {
        contentType: mime,
        cacheControl: "31536000",
        upsert: false,
      });

    if (uploadErr) {
      return NextResponse.json(
        { error: uploadErr.message || "Tải file nhạc lên thất bại." },
        { status: 500 }
      );
    }

    const { data: pub } = db.storage.from(AUDIO_BUCKET).getPublicUrl(parsed.objectPath);

    void logAuditEvent({
      category: "settings",
      action: "admin_upload_music_track",
      status: "success",
      actorType: "admin",
      actorId: adminEmail,
      targetType: "music_track",
      targetId: parsed.objectPath,
      summary: `Tải bài hát "${parsed.suggestedTitle}" lên Supabase Storage`,
      metadata: { filename: file.name, size: file.size, publicUrl: pub.publicUrl },
    });

    return NextResponse.json({
      success: true,
      path: parsed.objectPath,
      publicUrl: pub.publicUrl,
      suggestedTitle: parsed.suggestedTitle,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Không thể tải bài hát lên lúc này.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
