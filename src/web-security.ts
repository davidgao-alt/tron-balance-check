import cors from "cors";
import { Express, Request } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { isIP } from "node:net";

const sr = "https://tronscan-sr-metrics.onrender.com";
const walletHost = "troninc-wallet-event-query.onrender.com";
const isRender = process.env.RENDER === "true";
let loggedSource = false;

function clientKey(req: Request) {
  // Render's public ingress overwrites this header. Local deployments use the socket.
  const edgeIp = isRender ? req.get("CF-Connecting-IP") : undefined;
  const trustedEdge = Boolean(edgeIp && isIP(edgeIp));
  if (isRender && !loggedSource) {
    console.info("API rate limit client source", trustedEdge ? "Render edge" : "socket");
    loggedSource = true;
  }
  const address = trustedEdge ? edgeIp : req.socket.remoteAddress;
  return ipKeyGenerator(address || "127.0.0.1");
}

const limit = (max: number, identifier: string) => rateLimit({
  windowMs: 60000, limit: max, keyGenerator: clientKey, identifier,
  standardHeaders: "draft-7", legacyHeaders: false,
});

export function configureWebSecurity(app: Express) {
  app.disable("x-powered-by");
  const hostname = process.env.RENDER_EXTERNAL_HOSTNAME;
  const csp = [
    "default-src 'self'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'none'",
    "form-action 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
    "connect-src 'self'" + (hostname === new URL(sr).hostname ? " https://" + walletHost : ""),
  ].join("; ");
  const header = process.env.DASHBOARD_CSP_REPORT_ONLY === "true" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";
  app.use((_req, res, next) => {
    res.set({ [header]: csp, "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
    next();
  });

  // USDT is hosted by SR and queries the Wallet database. Same-origin clients need no CORS grant.
  if (hostname === walletHost) {
    app.get("/api/schema", cors({ origin: [sr], methods: ["GET"] }));
    const options = cors({ origin: [sr], methods: ["POST"], allowedHeaders: ["Content-Type"],
      exposedHeaders: ["Content-Disposition"], maxAge: 600 });
    app.options(["/api/sql", "/api/sql-csv"], options);
    app.post(["/api/sql", "/api/sql-csv"], options);
  }
  app.use(["/api/sql", "/api/sql-csv", "/api/schema"], limit(60, "sql"));
  app.use("/api/top5", limit(10, "top5"));
  app.use("/api/mstr-sharplink/refresh", limit(6, "refresh"));
  app.use(["/api/wallet/latest", "/api/sr/latest", "/api/mstr-sharplink/latest"], limit(30, "latest"));
}
