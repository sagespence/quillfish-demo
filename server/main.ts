// Run the built site and its MCP server on one origin.
import { createApp } from './app.ts';
import { trustedHops } from './limit.ts';

const port = Number(process.env.PORT ?? '3000');
const host = process.env.BIND_ADDRESS ?? '127.0.0.1';
const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean);
const approvalTtlMs = process.env.APPROVAL_TTL_MS === undefined ? undefined : Number(process.env.APPROVAL_TTL_MS);

const trustedProxyHops = trustedHops(process.env.TRUSTED_PROXY_HOPS);

const server = createApp({ allowedOrigins, approvalTtlMs, trustedProxyHops });
server.listen(port, host, () => {
  const address = server.address();
  const boundPort = address && typeof address === 'object' ? address.port : port;
  console.log(`Quillfish is available at http://${host}:${boundPort}`);
});

// A host stops the container with SIGTERM. Take no new request, let those in progress finish, and cut what is
// still open after five seconds. A process that is first in its container has to ask for these signals.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    server.close();
    setTimeout(() => server.closeAllConnections(), 5_000).unref();
  });
}
