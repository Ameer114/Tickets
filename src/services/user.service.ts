import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { generateToken } from "./auth.service";

type RegisterUserInput = {
  name: string;
  email: string;
  password: string;
};

export async function registerUser(data: RegisterUserInput) {
  const normalizedEmail = data.email.trim().toLowerCase();

  // Check whether the email is already registered
  const existingUser = await prisma.user.findUnique({
    where: {
      email: normalizedEmail,
    },
  });

  if (existingUser) {
    throw new Error("EMAIL_ALREADY_EXISTS");
  }

  // Hash the password before storing it
  const passwordHash = await bcrypt.hash(data.password, 12);

  // Create the user in PostgreSQL
  const user = await prisma.user.create({
    data: {
      name: data.name.trim(),
      email: normalizedEmail,
      passwordHash,
    },
    select: {
      id: true,
      name: true,
      email: true,
      globalRole: true,
      createdAt: true,
    },
  });

  // Generate JWT for the newly registered user
  const token = await generateToken(user.id);

  return {
    user,
    token,
  };
}


export async function loginUser(email: string, password: string) {
  const normalizedEmail = email.trim().toLowerCase();

  // Find user by email
  const user = await prisma.user.findUnique({
    where: {
      email: normalizedEmail,
    },
  });

  // Reject if user doesn't exist or has no password
  if (!user || !user.passwordHash) {
    throw new Error("INVALID_CREDENTIALS");
  }

  // Compare entered password with stored hash
  const isPasswordValid = await bcrypt.compare(
    password,
    user.passwordHash
  );

  if (!isPasswordValid) {
    throw new Error("INVALID_CREDENTIALS");
  }

  // Generate JWT
  const token = await generateToken(user.id);

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      globalRole: user.globalRole,
      createdAt: user.createdAt,
    },
    token,
  };
}
