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

if (!process.env.INTERNAL_CRON_SECRET) {
  process.env.INTERNAL_CRON_SECRET = crypto.randomBytes(24).toString("hex");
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
    const remote = req.socket?.remoteAddress || "";
    const normalized = remote.startsWith("::ffff:") ? remote.slice(7) : remote;
    if (normalized) {
      req.headers["x-socket-ip"] = normalized;
      if (!req.headers["x-forwarded-for"]) {
        req.headers["x-real-ip"] = normalized;
      }
    }
    handle(req, res);
  });

  server.listen(port, hostname, () => {
    console.log(`> MetaLeads CRM ready on http://localhost:${port}`);
    for (const ip of getPrivateLanIps()) {
      console.log(`> Private LAN URL for Agents: http://${ip}:${port}/login`);
    }

    // Background Gmail auto-sync check every 60 seconds
    setInterval(() => {
      fetch(`http://127.0.0.1:${port}/api/gmail/auto-sync`, {
        method: "POST",
        headers: {
          "x-internal-cron-secret": process.env.INTERNAL_CRON_SECRET || "",
        },
      }).catch(() => {});
    }, 60_000);
  });
});
