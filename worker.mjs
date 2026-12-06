import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { x402HTTPResourceServer } from '@x402/core/http';
import { bazaarResourceServerExtension, declareDiscoveryExtension } from '@x402/extensions/bazaar';
import { createPaymentWrapper, x402ResourceServer } from '@x402/mcp';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { analyzeRenewals, example, preview } from './renewal-analysis.mjs';
import { registerSearchDiscovery } from './search-discovery.mjs';
import { buildPaymentPage } from './payment-page.mjs';

const NETWORK = 'eip155:8453';
const PRICE = '0.04';
const NAME = 'SaaS Renewal Change Analyzer';
const TOOL = 'analyze_saas_renewals';
const description = 'Compare current subscription prices and seat counts with proposed renewal terms. Estimate monthly and annualized cost changes and show provided notice deadlines. All data is supplied by the caller and is not stored.';
const rowSchema = z.object({ id: z.string().min(1).max(120), vendor: z.string().min(1).max(200), current_unit_price: z.string(), current_seats: z.number().int().min(0), renewal_unit_price: z.string(), renewal_seats: z.number().int().min(0), billing_period_months: z.number().int().min(1).max(36), renewal_date: z.string(), notice_deadline: z.string() });
const inputSchema = z.object({ currency: z.string().regex(/^[A-Z]{3}$/), as_of: z.string(), subscriptions: z.array(rowSchema).min(1).max(500) });
const previewSchema = inputSchema.extend({ subscriptions: z.array(rowSchema).min(1).max(1) });
const outputSchema = z.object({ currency: z.string(), as_of: z.string(), methodology: z.string(), counts: z.record(z.string(), z.number()), current_annualized_total: z.string(), renewal_annualized_total: z.string(), annualized_cost_change_total: z.string(), subscriptions: z.array(z.record(z.string(), z.unknown())) });
function jsonResult(value) { return { structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] }; }
async function sha256(value) { const bytes = new TextEncoder().encode(JSON.stringify(value)); const digest = await crypto.subtle.digest('SHA-256', bytes); return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join(''); }
async function stripeJson(url, secret, init = {}) { const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${secret}`, ...(init.headers ?? {}) } }); const data = await response.json(); if (!response.ok) throw new Error(data?.error?.message ?? `Stripe returned ${response.status}.`); return data; }

export function createApp() {
  const app = new Hono();
  let httpServer; let httpRecipient;
  async function getPaymentServer(recipient) {
    if (httpServer && httpRecipient === recipient) return httpServer;
    const server = new x402ResourceServer(new HTTPFacilitatorClient({ url: 'https://facilitator.payai.network' })).register(NETWORK, new ExactEvmScheme()).registerExtension(bazaarResourceServerExtension);
    await server.initialize();
    httpRecipient = recipient;
    httpServer = new x402HTTPResourceServer(server, { 'POST /v1/analyze': { accepts: [{ scheme: 'exact', network: NETWORK, payTo: recipient, price: `$${PRICE}` }], description, mimeType: 'application/json', serviceName: NAME, extensions: declareDiscoveryExtension({ bodyType: 'json', inputSchema: z.toJSONSchema(inputSchema), input: example, output: { example: analyzeRenewals(example), schema: z.toJSONSchema(outputSchema) } }) } });
    await httpServer.initialize(); return httpServer;
  }
  registerSearchDiscovery(app, ['/']);
  app.use('/v1/*', cors({ origin: '*', allowMethods: ['POST', 'OPTIONS'], allowHeaders: ['Content-Type', 'Payment-Signature'], exposeHeaders: ['Payment-Required', 'Payment-Response'] }));
  app.use('/mcp', cors({ origin: '*', allowMethods: ['POST', 'OPTIONS'], allowHeaders: ['Content-Type', 'Accept', 'MCP-Protocol-Version', 'MCP-Session-Id', 'Last-Event-ID', 'x402/payment'], exposeHeaders: ['MCP-Session-Id', 'MCP-Protocol-Version'] }));
  app.use('/v1/*', bodyLimit({ maxSize: 262144 })); app.use('/mcp', bodyLimit({ maxSize: 262144 }));
  app.get('/', c => c.html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${NAME}</title><main style="max-width:52rem;margin:3rem auto;padding:0 1rem;font:1rem/1.55 system-ui"><h1>${NAME}</h1><p>${description}</p><p>Free preview: one subscription row. Full report: ${PRICE} USDC on Base via x402, or CAD $0.50 through Stripe when configured.</p><p><a href="/example">Example</a> · <a href="/payments">Payment options</a> · <a href="/mcp">MCP endpoint</a></p><pre>{"mcpServers":{"saas-renewal-change-analyzer":{"url":"${new URL('/mcp', c.req.url)}"}}}</pre><p>This compares numbers you provide. It does not interpret contract language or cancel services.</p></main>`));
  app.get('/health', c => c.json({ status: 'ok' }));
  app.get('/payments', c => c.html(buildPaymentPage({ name: NAME, price: `${PRICE} USDC on Base` }), 200, { 'Cache-Control': 'no-store' }));
  app.get('/example', c => c.json({ request: { ...example, subscriptions: example.subscriptions.slice(0, 1) }, full_example_request: example, preview: preview(example), full_example: analyzeRenewals(example) }));
  app.get('/.well-known/x402', async c => { const scheme = new ExactEvmScheme(); const accepts = /^0x[a-f\d]{40}$/i.test(c.env.PAY_TO ?? '') ? await scheme.parsePrice(`$${PRICE}`, NETWORK) : undefined; return c.json({ x402Version: 2, name: NAME, resources: [{ url: new URL('/mcp', c.req.url).href, method: 'POST', description, network: NETWORK, price_usdc: PRICE, ...(accepts && { accepts: [{ scheme: 'exact', network: NETWORK, payTo: c.env.PAY_TO, ...accepts }] }) }] }); });
  app.get('/openapi.json', c => c.json({ openapi: '3.1.0', info: { title: NAME, version: '0.1.2', description }, paths: { '/v1/preview': { post: { summary: 'Free one-row preview', requestBody: { required: true, content: { 'application/json': { schema: z.toJSONSchema(previewSchema) } } }, responses: { 200: { description: 'Preview result' }, 400: { description: 'Invalid input' } } } }, '/v1/analyze': { post: { summary: 'Full x402 report', requestBody: { required: true, content: { 'application/json': { schema: z.toJSONSchema(inputSchema), example } } }, responses: { 200: { description: 'Report' }, 402: { description: 'Payment required' } } } } } }));
  app.post('/v1/preview', async c => { try { return c.json(preview(previewSchema.parse(await c.req.json()))); } catch (e) { return c.json({ error: e.issues?.[0]?.message ?? e.message }, 400); } });
  app.post('/v1/analyze', async c => {
    let report; try { report = analyzeRenewals(inputSchema.parse(await c.req.json())); } catch (e) { return c.json({ error: e.issues?.[0]?.message ?? e.message }, 400); }
    const recipient = c.env.PAY_TO; if (!/^0x[a-f\d]{40}$/i.test(recipient ?? '')) return c.json({ error: 'Payment unavailable.' }, 503);
    const server = await getPaymentServer(recipient);
    const requestContext = { adapter: { getHeader: n => c.req.header(n), getMethod: () => c.req.method, getPath: () => c.req.path, getUrl: () => c.req.url, getAcceptHeader: () => c.req.header('Accept') || '', getUserAgent: () => c.req.header('User-Agent') || '' }, path: c.req.path, method: c.req.method, paymentHeader: c.req.header('PAYMENT-SIGNATURE') };
    const payment = await server.processHTTPRequest(requestContext);
    if (payment.type === 'payment-error') return new Response(JSON.stringify(payment.response.body || {}), { status: payment.response.status, headers: payment.response.headers });
    if (payment.type !== 'payment-verified') return c.json(report);
    const responseBody = new TextEncoder().encode(JSON.stringify(report));
    const settled = await server.processSettlement(payment.paymentPayload, payment.paymentRequirements, payment.declaredExtensions, { request: requestContext, responseBody, responseHeaders: { 'content-type': 'application/json' } }, undefined, payment.beforeHandlerSettlement);
    if (!settled.success) return new Response(JSON.stringify(settled.response.body || {}), { status: settled.response.status, headers: settled.response.headers });
    if (/^0x[a-f\d]{64}$/i.test(settled.transaction ?? '')) console.info(JSON.stringify({ event: 'x402_settlement_response', gross_usdc: PRICE, tx: settled.transaction }));
    return new Response(responseBody, { status: 200, headers: new Headers({ 'content-type': 'application/json', ...settled.headers, 'cache-control': 'private' }) });
  });
  app.post('/v1/stripe-checkout', async c => {
    const secret = c.env.STRIPE_SECRET_KEY; if (!secret) return c.json({ error: 'Stripe is not configured.' }, 503);
    let input; try { input = inputSchema.parse(await c.req.json()); analyzeRenewals(input); } catch (e) { return c.json({ error: e.issues?.[0]?.message ?? e.message }, 400); }
    try { const hash = await sha256(input); const origin = new URL(c.req.url).origin; const form = new URLSearchParams({ mode: 'payment', success_url: `${origin}/stripe/return?session_id={CHECKOUT_SESSION_ID}`, cancel_url: `${origin}/payments?cancelled=1`, client_reference_id: hash, 'line_items[0][price_data][currency]': 'cad', 'line_items[0][price_data][unit_amount]': '50', 'line_items[0][price_data][product_data][name]': 'SaaS Renewal Change report', 'line_items[0][quantity]': '1', 'metadata[report_hash]': hash }); const session = await stripeJson('https://api.stripe.com/v1/checkout/sessions', secret, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form }); return c.json({ checkout_url: session.url, session_id: session.id }); } catch (e) { return c.json({ error: `Stripe checkout could not be created: ${e.message}` }, 502); }
  });
  app.post('/v1/stripe-result', async c => {
    const secret = c.env.STRIPE_SECRET_KEY; if (!secret) return c.json({ error: 'Stripe is not configured.' }, 503);
    let body; try { body = await c.req.json(); } catch { return c.json({ error: 'Expected JSON input.' }, 400); }
    if (typeof body.session_id !== 'string' || !/^cs_(test_|live_)?[A-Za-z0-9]+$/.test(body.session_id)) return c.json({ error: 'Invalid checkout session id.' }, 400);
    let input; try { input = inputSchema.parse(body.report); analyzeRenewals(input); } catch (e) { return c.json({ error: e.issues?.[0]?.message ?? e.message }, 400); }
    try { const session = await stripeJson(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(body.session_id)}`, secret); const hash = await sha256(input); if (session.payment_status !== 'paid' || session.status !== 'complete' || session.currency !== 'cad' || session.amount_total !== 50 || session.metadata?.report_hash !== hash) return c.json({ error: 'Payment is incomplete or does not match this report input.' }, 402); return c.json(analyzeRenewals(input)); } catch (e) { return c.json({ error: `Stripe payment could not be verified: ${e.message}` }, 502); }
  });
  app.get('/stripe/return', c => c.html('<!doctype html><meta charset="utf-8"><h1>Checkout complete</h1><p>Resubmit the same report JSON and session ID to <code>POST /v1/stripe-result</code>. Inputs are not stored.</p>'));
  app.post('/mcp', async c => {
    const recipient = c.env.PAY_TO; if (!/^0x[a-f\d]{40}$/i.test(recipient ?? '')) return c.text('Payment configuration unavailable', 503);
    const server = new McpServer({ name: 'saas-renewal-change-analyzer', version: '0.1.2' }, { instructions: 'Use the free one-row preview before requesting a paid report. Supply only pricing and deadline fields needed. This report is an arithmetic scenario and does not interpret contract terms.' });
    let paidWrapper;
    server.registerTool('preview_saas_renewals', { title: 'Free renewal comparison preview', description: 'Compare one subscription row free.', inputSchema: previewSchema.shape, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }, args => jsonResult(preview(args)));
    server.registerTool(TOOL, { title: 'Full SaaS renewal comparison', description: `${description} Costs ${PRICE} USDC on Base via x402.`, inputSchema: inputSchema.shape }, async (args, context) => {
      if (!paidWrapper) { const x402 = new x402ResourceServer(new HTTPFacilitatorClient({ url: 'https://facilitator.payai.network' })).register(NETWORK, new ExactEvmScheme()).registerExtension(bazaarResourceServerExtension); await x402.initialize(); const accepts = await x402.buildPaymentRequirements({ scheme: 'exact', network: NETWORK, payTo: recipient, price: `$${PRICE}` }); paidWrapper = createPaymentWrapper(x402, { accepts, resource: { url: `mcp://tool/${TOOL}`, description, mimeType: 'application/json', serviceName: NAME }, extensions: declareDiscoveryExtension({ toolName: TOOL, description, transport: 'streamable-http', inputSchema: z.toJSONSchema(inputSchema), example, output: { example: analyzeRenewals(example) } }), hooks: { onAfterSettlement: ({ settlement }) => { if (/^0x[a-f\d]{64}$/i.test(settlement.transaction ?? '')) console.info(JSON.stringify({ event: 'x402_settlement_response', gross_usdc: PRICE, tx: settlement.transaction })); } } }); }
      return paidWrapper(async data => jsonResult(analyzeRenewals(data)))(args, context);
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try { await server.connect(transport); return await transport.handleRequest(c.req.raw); } finally { await server.close(); }
  });
  app.get('/mcp', c => c.text('Use POST for stateless Streamable HTTP MCP.', 405, { Allow: 'POST' }));
  return app;
}
const app = createApp();
export default app;
