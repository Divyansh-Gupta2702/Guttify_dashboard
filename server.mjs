import http from "node:http";
import os from "node:os";
import next from "next";

const dev =
  !process.argv.includes("--prod") && process.env.NODE_ENV !== "production";
const port = parseInt(process.env.PORT || "3000", 10);
const hostname = process.env.HOSTNAME || "0.0.0.0";

function getPrivateLanIps() {
  const nets = os.networkInterfaces();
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
        result.push(addr.address);
      }
    }
  }
  return result;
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
  });
});
