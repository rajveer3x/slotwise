// Proxy handles authentication. Pages and services check current roles and scope.
export function evaluateProxyAccess(pathname, actor) {
  if (actor?.active) return { action: "allow" };
  if (pathname.startsWith("/api/")) {
    return {
      action: "json_error",
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required.",
    };
  }
  return { action: "redirect_login" };
}
