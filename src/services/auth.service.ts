import { SignJWT, jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";

const secret = new TextEncoder().encode(
  process.env.JWT_SECRET!
);

export async function generateToken(userId: string) {
  return await new SignJWT({ userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("1d")
    .sign(secret);
}


export async function verifyToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, secret);

    // Ensure the token contains a valid user ID
    if (typeof payload.userId !== "string") {
      return null;
    }

    return {
      userId: payload.userId,
    };
  } catch {
    // Invalid, expired or tampered token
    return null;
  }
}


export async function getAuthenticatedUser(token: string) {
  const payload = await verifyToken(token);

  if (!payload) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: {
      id: payload.userId,
    },
    select: {
      id: true,
      name: true,
      email: true,
      globalRole: true,
    },
  });

  return user;
}

