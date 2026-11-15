import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/server/http";
import { limit } from "@/lib/server/rate-limit";
import { cookieOptions, createSession, sessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    limit("login:all", 30, 60);
    const session = createSession(body.code);
    const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(sessionCookie, session.value, { ...cookieOptions, maxAge: session.maxAge });
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    await readJson(request);
    const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(sessionCookie, "", { ...cookieOptions, maxAge: 0 });
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
