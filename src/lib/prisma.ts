import dns from "node:dns";
import net from "node:net";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const connectionString = process.env.DATABASE_URL!;

const FALLBACK_DNS_SERVERS = ["8.8.8.8", "1.1.1.1"];
const FALLBACK_CACHE_TTL_MS = 15 * 60_000; // 15 minutes across all route chunks
const OS_DNS_GRACE_MS = 400; // Trigger 8.8.8.8 in parallel if OS DNS stalls > 400ms

type DnsCacheEntry = { addresses: dns.LookupAddress[]; expiresAt: number };

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaPoolVersion?: number;
  dnsFallbackCache?: Map<string, DnsCacheEntry>;
  dnsFallbackResolver?: dns.Resolver;
};

const POOL_VERSION = 2;

const fallbackResolver =
  globalForPrisma.dnsFallbackResolver ?? new dns.Resolver();
fallbackResolver.setServers(FALLBACK_DNS_SERVERS);
globalForPrisma.dnsFallbackResolver = fallbackResolver;

const dnsFallbackCache =
  globalForPrisma.dnsFallbackCache ?? new Map<string, DnsCacheEntry>();
globalForPrisma.dnsFallbackCache = dnsFallbackCache;

function resolveWithFallbackDns(
  hostname: string
): Promise<dns.LookupAddress[]> {
  const cached = dnsFallbackCache.get(hostname);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.addresses);
  }

  return new Promise((resolve, reject) => {
    fallbackResolver.resolve4(hostname, (err4, ips4) => {
      if (!err4 && ips4 && ips4.length > 0) {
        const addresses: dns.LookupAddress[] = ips4.map((address) => ({
          address,
          family: 4,
        }));
        dnsFallbackCache.set(hostname, {
          addresses,
          expiresAt: Date.now() + FALLBACK_CACHE_TTL_MS,
        });
        resolve(addresses);
        return;
      }

      fallbackResolver.resolve6(hostname, (err6, ips6) => {
        if (!err6 && ips6 && ips6.length > 0) {
          const addresses: dns.LookupAddress[] = ips6.map((address) => ({
            address,
            family: 6,
          }));
          dnsFallbackCache.set(hostname, {
            addresses,
            expiresAt: Date.now() + FALLBACK_CACHE_TTL_MS,
          });
          resolve(addresses);
          return;
        }

        reject(err4 || err6 || new Error(`DNS lookup failed for ${hostname}`));
      });
    });
  });
}

function lookupWithDnsFallback(
  hostname: string,
  options: dns.LookupOptions,
  callback: (...args: unknown[]) => void
) {
  const cached = dnsFallbackCache.get(hostname);
  if (cached && cached.expiresAt > Date.now()) {
    if (options.all) {
      callback(null, cached.addresses);
    } else {
      callback(null, cached.addresses[0].address, cached.addresses[0].family);
    }
    return;
  }

  let settled = false;
  let lastOsError: NodeJS.ErrnoException | null = null;

  const finishSuccess = (addresses: dns.LookupAddress[]) => {
    if (settled) return;
    settled = true;
    clearTimeout(fallbackTimer);
    if (options.all) {
      callback(null, addresses);
    } else {
      callback(null, addresses[0].address, addresses[0].family);
    }
  };

  const triggerFallback = () => {
    if (settled || net.isIP(hostname) !== 0) return;
    void resolveWithFallbackDns(hostname)
      .then(finishSuccess)
      .catch((fbErr) => {
        if (!settled) {
          settled = true;
          callback(lastOsError || fbErr);
        }
      });
  };

  // Start fallback resolver quickly if OS DNS hangs instead of waiting 4-9s
  const fallbackTimer = setTimeout(triggerFallback, OS_DNS_GRACE_MS);

  dns.lookup(hostname, options, (osErr, addressOrList, family) => {
    if (settled) return;

    if (!osErr) {
      settled = true;
      clearTimeout(fallbackTimer);
      if (options.all) {
        callback(null, addressOrList);
      } else {
        callback(null, addressOrList, family);
      }
      return;
    }

    lastOsError = osErr as NodeJS.ErrnoException;
    const code = lastOsError.code;
    const isRecoverableDnsError =
      code === "ENOTFOUND" ||
      code === "EAI_AGAIN" ||
      code === "ESERVFAIL" ||
      code === "ETIMEOUT" ||
      code === "EREFUSED";

    if (!isRecoverableDnsError || net.isIP(hostname) !== 0) {
      settled = true;
      clearTimeout(fallbackTimer);
      callback(osErr);
      return;
    }

    clearTimeout(fallbackTimer);
    triggerFallback();
  });
}

class DnsFallbackSocket extends net.Socket {
  override connect(...args: unknown[]): this {
    if (
      (typeof args[0] === "number" || typeof args[0] === "string") &&
      typeof args[1] === "string"
    ) {
      const port = Number(args[0]);
      const host = args[1];
      const cb =
        typeof args[2] === "function" ? (args[2] as () => void) : undefined;
      return super.connect(
        {
          port,
          host,
          lookup: lookupWithDnsFallback as net.LookupFunction,
        },
        cb
      );
    }
    return super.connect(...(args as Parameters<net.Socket["connect"]>));
  }
}

const adapter = new PrismaPg({
  connectionString,
  max: 10,
  idleTimeoutMillis: 120_000,
  connectionTimeoutMillis: 15_000,
  keepAlive: true,
  stream: () => new DnsFallbackSocket(),
});

const client =
  globalForPrisma.prisma && globalForPrisma.prismaPoolVersion === POOL_VERSION
    ? globalForPrisma.prisma
    : new PrismaClient({ adapter });

export const prisma = client;

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
  globalForPrisma.prismaPoolVersion = POOL_VERSION;
}
