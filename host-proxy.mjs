import http from "node:http";
import os from "node:os";

const proxyPort = parseInt(process.env.PROXY_PORT || "8080", 10);
const proxyHost = process.env.PROXY_HOST || "0.0.0.0";
const targetHost = process.env.TARGET_HOST || "127.0.0.1";
const targetPort = parseInt(process.env.TARGET_PORT || "3000", 10);

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function normalizeIp(raw) {
  if (!raw) return "127.0.0.1";
  if (raw === "::1" || raw === "0:0:0:0:0:0:0:1") return "127.0.0.1";
  if (raw.startsWith("::ffff:")) return raw.slice(7);
  return raw;
}

function getPrivateLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const [name, list] of Object.entries(nets)) {
    if (!list) continue;
    const lower = name.toLowerCase();
    if (
      lower.includes("vethernet") ||
      lower.includes("wsl") ||
      lower.includes("hyper-v") ||
      lower.includes("docker") ||
      lower.includes("vmware") ||
      lower.includes("virtualbox")
    ) {
      continue;
    }
    for (const addr of list) {
      if (addr.family === "IPv4" && !addr.internal) {
        ips.push(addr.address);
      }
    }
  }
  return ips;
}

const server = http.createServer((req, res) => {
  const clientIp = normalizeIp(req.socket?.remoteAddress);
  const headers = {};
  for (const [key, val] of Object.entries(req.headers)) {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase()) && val !== undefined) {
      headers[key] = val;
    }
  }
  headers["x-forwarded-for"] = clientIp;
  headers["x-real-ip"] = clientIp;
  if (req.headers.host) {
    headers["x-forwarded-host"] = req.headers.host;
  }
  headers["x-forwarded-proto"] = "http";

  const proxyReq = http.request(
    {
      hostname: targetHost,
      port: targetPort,
      path: req.url || "/",
      method: req.method,
      headers,
    },
    (proxyRes) => {
      proxyRes.on("error", () => {
        if (!res.destroyed) res.destroy();
      });
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
    }
  );

  if (!req.url?.startsWith("/api/events")) {
    proxyReq.setTimeout(30_000, () => {
      proxyReq.destroy(new Error("Upstream timeout"));
    });
  }

  proxyReq.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: "Upstream Guttify Dashboard server unreachable",
        })
      );
    } else if (!res.destroyed) {
      res.destroy();
    }
  });

  req.on("error", () => {
    proxyReq.destroy();
  });

  req.pipe(proxyReq);
});

server.listen(proxyPort, proxyHost, () => {
  console.log(
    `> Reverse proxy listening on http://${proxyHost}:${proxyPort} -> http://${targetHost}:${targetPort}`
  );
  for (const ip of getPrivateLanIps()) {
    console.log(`> LAN Agent Signup URL: http://${ip}:${proxyPort}/login`);
  }
});
