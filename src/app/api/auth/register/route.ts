import { NextResponse } from "next/server"
import { hash } from "bcryptjs"
import { prisma } from "@/lib/prisma"
import { registerSchema, safeParseBody } from "@/lib/validation"
import { rateLimit, getRateLimitKey } from "@/lib/rate-limit"
import { isBootstrapAdminEmail } from "@/lib/admin-bootstrap"

export async function POST(req: Request) {
  // Rate limit: 5 registration attempts per 10 minutes per IP
  const limiter = await rateLimit(`register:${getRateLimitKey(req)}`, {
    limit: 5,
    windowMs: 10 * 60 * 1000,
  })
  if (!limiter.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(Math.ceil((limiter.resetTime - Date.now()) / 1000)) },
      },
    )
  }

  try {
    const parsed = await safeParseBody(req, registerSchema)
    if ("error" in parsed) return parsed.error

    const { name, email, password } = parsed.data

    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) {
      return NextResponse.json({ error: "Email already registered" }, { status: 409 })
    }

    const hashedPassword = await hash(password, 12)

    // Emails listed in ADMIN_EMAILS register as admins (bootstrap). Everyone
    // else starts on the FREE plan — Pro, including the free trial, is
    // admin-managed: the user requests a trial from Settings and an
    // administrator approves it (see /api/user/trial-request).
    const role = isBootstrapAdminEmail(email) ? "ADMIN" : undefined

    await prisma.user.create({
      data: {
        name: name || null,
        email,
        password: hashedPassword,
        ...(role ? { role } : {}),
        wallets: {
          create: { name: "Bank", type: "BANK", openingBalance: 0 },
        },
      },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Registration error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
