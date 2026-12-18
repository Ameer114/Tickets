import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/crypto";

async function getVapidConfig() {
  const cfg = await prisma.platformVcsConfig.findUnique({
    where: { provider: "GITHUB" },
    select: {
      vapidPublicKey: true,
      vapidPrivateKeyEncrypted: true,
      vapidSubject: true,
    },
  });

  const publicKey =
    cfg?.vapidPublicKey || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || "";
  const privateKey = cfg?.vapidPrivateKeyEncrypted
    ? decryptSecret(cfg.vapidPrivateKeyEncrypted)
    : process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject =
    cfg?.vapidSubject || process.env.VAPID_SUBJECT?.trim() || "mailto:admin@localhost";

  return {
    configured: Boolean(publicKey && privateKey),
    publicKey: publicKey || null,
    privateKey: privateKey || null,
    subject,
  };
}

export async function getVapidStatus() {
  const cfg = await getVapidConfig();
  return {
    configured: cfg.configured,
    publicKey: cfg.publicKey,
  };
}

export async function savePushSubscription(
  userId: string,
  input: {
    endpoint: string;
    keys: {
      p256dh: string;
      auth: string;
    };
  }
) {
  return prisma.pushSubscription.upsert({
    where: { endpoint: input.endpoint },
    create: {
      userId,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
    },
    update: {
      userId,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
    },
  });
}

export async function removePushSubscription(
  userId: string,
  endpoint?: string
) {
  if (endpoint) {
    await prisma.pushSubscription.deleteMany({
      where: { userId, endpoint },
    });
    return;
  }
  await prisma.pushSubscription.deleteMany({
    where: { userId },
  });
}

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(str: string): Buffer {
  const padded = str
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(str.length / 4) * 4, "=");
  return Buffer.from(padded, "base64");
}

function buildVapidJwt(
  audience: string,
  subject: string,
  publicKeyB64Url: string,
  privateKeyB64Url: string
): string {
  const header = toBase64Url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const payload = toBase64Url(
    JSON.stringify({
      aud: audience,
      exp,
      sub: subject,
    })
  );
  const signingInput = `${header}.${payload}`;

  const rawPub = fromBase64Url(publicKeyB64Url);
  const x = toBase64Url(rawPub.subarray(1, 33));
  const y = toBase64Url(rawPub.subarray(33, 65));

  const keyObject = crypto.createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: privateKeyB64Url,
      x,
      y,
    },
    format: "jwk",
  });

  const derOrRaw = crypto.sign("sha256", Buffer.from(signingInput), {
    key: keyObject,
    dsaEncoding: "ieee-p1363",
  });

  return `${signingInput}.${toBase64Url(derOrRaw)}`;
}

function encryptWebPushPayload(
  payloadJson: string,
  clientPublicKeyB64Url: string,
  authSecretB64Url: string
): Buffer {
  // RFC 8291 (aes128gcm) encryption
  const clientPublicKey = fromBase64Url(clientPublicKeyB64Url);
  const authSecret = fromBase64Url(authSecretB64Url);
  const salt = crypto.randomBytes(16);

  const serverEcdh = crypto.createECDH("prime256v1");
  const serverPublicKey = serverEcdh.generateKeys();
  const sharedSecret = serverEcdh.computeSecret(clientPublicKey);

  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    clientPublicKey,
    serverPublicKey,
  ]);
  const ikm = Buffer.from(
    crypto.hkdfSync("sha256", sharedSecret, authSecret, keyInfo, 32)
  );

  const cek = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      ikm,
      salt,
      Buffer.from("Content-Encoding: aes128gcm\0", "utf8"),
      16
    )
  );
  const nonce = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      ikm,
      salt,
      Buffer.from("Content-Encoding: nonce\0", "utf8"),
      12
    )
  );

  const plaintext = Buffer.concat([
    Buffer.from(payloadJson, "utf8"),
    Buffer.from([0x02]),
  ]);

  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(4096, 0);
  const keyLen = Buffer.from([serverPublicKey.length]);

  return Buffer.concat([
    salt,
    recordSize,
    keyLen,
    serverPublicKey,
    ciphertext,
  ]);
}

export async function sendWebPushToUsers(
  userIds: string[],
  payload: {
    title: string;
    body?: string;
    url?: string;
    tag?: string;
  }
) {
  const cfg = await getVapidConfig();
  if (!cfg.configured || !cfg.publicKey || !cfg.privateKey) {
    return;
  }

  const uniqueUserIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueUserIds.length === 0) return;

  const subscriptions = await prisma.pushSubscription.findMany({
    where: { userId: { in: uniqueUserIds } },
  });
  if (subscriptions.length === 0) return;

  const messageJson = JSON.stringify({
    title: payload.title,
    body: payload.body ?? "",
    url: payload.url ?? "/",
    tag: payload.tag ?? "jira-notification",
  });

  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      try {
        const endpointUrl = new URL(sub.endpoint);
        const audience = `${endpointUrl.protocol}//${endpointUrl.host}`;
        const jwt = buildVapidJwt(
          audience,
          cfg.subject,
          cfg.publicKey!,
          cfg.privateKey!
        );
        const encryptedBody = encryptWebPushPayload(
          messageJson,
          sub.p256dh,
          sub.auth
        );

        const res = await fetch(sub.endpoint, {
          method: "POST",
          headers: {
            TTL: "86400",
            "Content-Type": "application/octet-stream",
            "Content-Encoding": "aes128gcm",
            Authorization: `vapid t=${jwt}, k=${cfg.publicKey}`,
          },
          body: new Uint8Array(encryptedBody),
        });

        if (res.status === 404 || res.status === 410) {
          await prisma.pushSubscription
            .delete({ where: { id: sub.id } })
            .catch(() => {});
        }
      } catch {
        // Push delivery is best-effort and must never fail main requests
      }
    })
  );
}
