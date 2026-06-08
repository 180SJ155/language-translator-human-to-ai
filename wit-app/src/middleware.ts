import {withAuth} from "next-auth/middleware";

export default withAuth({
  secret:
    process.env.NEXTAUTH_SECRET ||
    "a_very_secure_secret_key_for_development_purposes_only",
  pages: {
    signIn: "/login",
  },
});

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api/auth (NextAuth endpoints)
     * - api/register (Registration endpoint)
     * - login (Login page)
     * - register (Registration page)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!api/auth|api/register|api/scheduler|login|register|_next/static|_next/image|favicon.ico).*)",
  ],
};
