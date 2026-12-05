import { serverEnvironment, setting } from "./environment";
import { ApiError } from "./http";

export function sessionSigningSecret() {
  const value = setting(serverEnvironment(), "SESSION_SECRET");
  if (!value || value.length < 32) throw new ApiError(503, "login_not_configured", "请在服务端配置会话密钥。");
  return value;
}

export function cookieValue(request: Request, name: string) {
  const prefix = name + "=";
  return request.headers.get("Cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(prefix))?.slice(prefix.length) ?? "";
}

export function sessionCookieHeader(request: Request, name: string, path: string, value: string, maxAge: number,
  sameSite: "Strict" | "Lax" = "Strict") {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Max-Age=${maxAge}; Path=${path}; HttpOnly; SameSite=${sameSite}${secure}`;
}
