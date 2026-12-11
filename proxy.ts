import type { NextRequest } from "next/server";
import { updateSupabaseSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSupabaseSession(request);
}

export const config = {
  matcher: [
    "/admin",
    "/admin/:path*",
    "/auth/:path*",
    "/api/admin/:path*",
    "/api/wallet",
    "/api/wallet/:path*",
    "/api/referral",
    "/api/referral/:path*",
    "/api/deals/resolve",
    "/api/affiliate/:path*",
    "/api/support/:path*",
  ],
};
