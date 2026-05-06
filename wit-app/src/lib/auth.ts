import {NextAuthOptions} from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import {db} from "@/lib/db";
import {users} from "@/lib/db/schema";
import {eq, or} from "drizzle-orm";

export const authOptions: NextAuthOptions = {
  secret:
    process.env.NEXTAUTH_SECRET ||
    "a_very_secure_secret_key_for_development_purposes_only",
  // 动态适配 Vercel 预览部署 URL，避免 CSRF 校验失败导致 401
  ...(process.env.VERCEL_URL && !process.env.NEXTAUTH_URL
    ? {url: `https://${process.env.VERCEL_URL}`}
    : {}),
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        identifier: {label: "Email or Username", type: "text"},
        password: {label: "Password", type: "password"},
      },
      async authorize(credentials) {
        if (!credentials?.identifier || !credentials?.password) {
          throw new Error("Missing credentials");
        }

        // 查找用户 (支持邮箱或用户名登录)
        let user;
        try {
          user = await db.query.users.findFirst({
            where: (users, {eq, or}) =>
              or(
                eq(users.email, credentials.identifier),
                eq(users.username, credentials.identifier),
              ),
            with: {
              role: true,
            },
          });
        } catch (e) {
          console.error("Database query error during login:", e);
          throw new Error("Authentication failed");
        }

        if (!user) {
          throw new Error("User not found");
        }

        // 校验密码
        const isPasswordValid = await bcrypt.compare(
          credentials.password,
          user.passwordHash,
        );
        if (!isPasswordValid) {
          throw new Error("Invalid password");
        }

        // 校验状态
        if (user.status !== "active") {
          throw new Error(`Account status is ${user.status}`);
        }

        // 更新最后登录时间 (异步，不阻塞)
        db.update(users)
          .set({lastActiveAt: new Date()})
          .where(eq(users.id, user.id))
          .execute()
          .catch(console.error);

        return {
          id: user.id,
          name: user.username,
          email: user.email,
          role: user.role,
        };
      },
    }),
  ],
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  callbacks: {
    async jwt({token, user}) {
      if (user) {
        token.id = user.id;
        token.role = (user as any).role;
      }

      // 每次解析 token 时从数据库获取最新状态
      if (token.id) {
        try {
          const dbUser = await db.query.users.findFirst({
            where: eq(users.id, token.id as string),
            with: {role: true},
          });

          if (!dbUser || dbUser.status !== "active") {
            token.error = "Disabled";
          } else {
            token.role = dbUser.role;
            delete token.error;
          }
        } catch (e) {
          console.error("JWT token DB validation error:", e);
        }
      }

      return token;
    },
    async session({session, token}) {
      if (token.error) {
        (session as any).error = token.error;
      }

      if (session.user) {
        session.user.id = token.id as string;
        (session.user as any).role = token.role;
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
};
