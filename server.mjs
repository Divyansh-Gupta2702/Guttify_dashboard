import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import next from "next";

const dev =
  !process.argv.includes("--prod") && process.env.NODE_ENV !== "production";
const port = parseInt(process.env.PORT || "3000", 10);
const hostname = process.env.HOSTNAME || "0.0.0.0";

const KNOWN_WEAK_SECRETS = new Set([
  "change-this-to-a-long-random-secret",
  "dev-guttify-dashboard-secret-change-in-production-32chars",
  "replace-with-a-long-random-secret",
]);

if (!dev) {
  const secret = (process.env.AUTH_SECRET || "").trim();
  if (secret.length < 32 || KNOWN_WEAK_SECRETS.has(secret)) {
    console.error(
      "FATAL: AUTH_SECRET must be set to a unique random string of at least 32 characters in production."
    );
    process.exit(1);
  }
}

if (!process.env.INTERNAL_CRON_SECRET) {
  process.env.INTERNAL_CRON_SECRET = crypto.randomBytes(24).toString("hex");
}

function normalizeRemoteIp(raw) {
  if (!raw) return "127.0.0.1";
  if (raw === "::1" || raw === "0:0:0:0:0:0:0:1") return "127.0.0.1";
  return raw.startsWith("::ffff:") ? raw.slice(7) : raw;
}

function isTrustedProxyIp(ip) {
  if (ip === "127.0.0.1" || ip.startsWith("127.")) return true;
  const configured = (process.env.TRUSTED_PROXY_IPS || "")
    .split(",")
    .map((s) => normalizeRemoteIp(s.trim()))
    .filter(Boolean);
  if (configured.includes(ip)) return true;

  if (fs.existsSync("/.dockerenv")) {
    const parts = ip.split(".").map(Number);
    if (parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) {
      return true;
    }
  }
  return false;
}

function getPrivateLanIps() {
  if (process.env.HOST_LAN_IP) {
    return process.env.HOST_LAN_IP.split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const nets = os.networkInterfaces();
  const inDocker = fs.existsSync("/.dockerenv");
  const ifaceNames = Object.keys(nets);
  const looksLikeBridgeContainer =
    inDocker &&
    !nets.docker0 &&
    ifaceNames.every((name) => name === "lo" || name.startsWith("eth"));
  const result = [];
  for (const [name, list] of Object.entries(nets)) {
    if (!list) continue;
    const lower = name.toLowerCase();
    if (
      lower.includes("vethernet") ||
      lower.includes("wsl") ||
      lower.includes("hyper-v") ||
      lower.includes("docker") ||
      lower.includes("vmware")
    ) {
      continue;
    }
    for (const addr of list) {
      if (addr.family === "IPv4" && !addr.internal) {
        const parts = addr.address.split(".").map(Number);
        const isDockerBridgeSubnet =
          parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
        if (looksLikeBridgeContainer && isDockerBridgeSubnet) {
          continue;
        }
        result.push(addr.address);
      }
    }
  }
  return result;
}

if (!dev && !process.env.__NEXT_PRIVATE_STANDALONE_CONFIG) {
  const requiredFilesPath = path.join(
    process.cwd(),
    ".next",
    "required-server-files.json"
  );
  if (fs.existsSync(requiredFilesPath)) {
    try {
      const { config } = JSON.parse(fs.readFileSync(requiredFilesPath, "utf8"));
      if (config?.output === "standalone") {
        process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(config);
      }
    } catch {
      // Fall back to default Next.js config loading
    }
  }
}

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = http.createServer((req, res) => {
    const normalized = normalizeRemoteIp(req.socket?.remoteAddress || "");
    req.headers["x-socket-ip"] = normalized;

    // Strip client-supplied forwarding headers unless connected through a trusted proxy
    if (!isTrustedProxyIp(normalized)) {
      delete req.headers["x-forwarded-for"];
      delete req.headers["x-forwarded-host"];
      delete req.headers["x-forwarded-proto"];
      req.headers["x-real-ip"] = normalized;
    } else if (!req.headers["x-forwarded-for"] && !req.headers["x-real-ip"]) {
      req.headers["x-real-ip"] = normalized;
    }

    if (req.url?.startsWith("/api/events")) {
      req.setTimeout(0);
      res.setTimeout(0);
    }

    handle(req, res);
  });

  server.requestTimeout = 60_000;
  server.headersTimeout = 30_000;

  let syncRunning = false;
  let syncTimer = null;

  server.listen(port, hostname, () => {
    console.log(`> Guttify Dashboard ready on http://${hostname}:${port}`);
    for (const ip of getPrivateLanIps()) {
      console.log(`> Private LAN URL for Agents: http://${ip}:${port}/login`);
    }

    // Background Gmail auto-sync check every 60 seconds (non-overlapping)
    syncTimer = setInterval(() => {
      if (syncRunning) return;
      syncRunning = true;
      fetch(`http://127.0.0.1:${port}/api/gmail/auto-sync`, {
        method: "POST",
        headers: {
          "x-internal-cron-secret": process.env.INTERNAL_CRON_SECRET || "",
        },
        signal: AbortSignal.timeout(55_000),
      })
        .catch(() => {})
        .finally(() => {
          syncRunning = false;
        });
    }, 60_000);
    syncTimer.unref?.();
  });

  const shutdown = async (signal) => {
    console.log(`> Received ${signal}, shutting down Guttify Dashboard...`);
    if (syncTimer) {
      clearInterval(syncTimer);
      syncTimer = null;
    }
    server.close(async () => {
      try {
        await globalThis.pgPool?.end?.();
      } catch {
        // Ignore pool shutdown errors
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref?.();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
});
