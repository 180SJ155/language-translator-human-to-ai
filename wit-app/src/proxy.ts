import {withAuth} from "next-auth/middleware";
import type {NextRequest} from "next/server";

const authProxy = withAuth({
  secret:
    process.env.NEXTAUTH_SECRET ||
    "a_very_secure_secret_key_for_development_purposes_only",
  pages: {
    signIn: "/login",
  },
});

export function proxy(request: NextRequest) {
  return authProxy(request as any, undefined as any);
}

export const config = {
  matcher: [
    "/((?!api/auth|api/register|api/scheduler|login|register|_next/static|_next/image|favicon.ico).*)",
  ],
};
