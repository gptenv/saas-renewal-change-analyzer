# SaaS Renewal Change Analyzer

A stateless MCP and HTTP report that compares a software subscription's current price and seat count with a proposed renewal. It annualizes both costs, calculates the change, and surfaces notice deadlines supplied by the user. It does not read contracts, verify terms, cancel services, or store rows.

## Trial and pricing

- Free preview: one subscription row.
- Full report: up to 500 rows for **0.04 USDC on Base** through x402.
- Optional Stripe Checkout: C$0.50 per report when `STRIPE_SECRET_KEY` is configured; results are released only after Stripe confirms payment for the same input hash.
- `/payments` lists manual payment arrangements. Manual transfers require prior coordination and are not automatically verified.

The trial performs deterministic calculations in the Worker without a database, paid model, external data API, or background job. No extra Cloudflare service is required.

## MCP

```json
{"mcpServers":{"saas-renewal-change-analyzer":{"type":"streamable-http","url":"https://saas-renewal-change-analyzer.defcronyke.workers.dev/mcp"}}}
```

Use `preview_saas_renewals` for a free one-row preview or `analyze_saas_renewals` for a paid report.

## HTTP

- `GET /example`
- `GET /payments`
- `GET /openapi.json`
- `GET /.well-known/x402`
- `POST /v1/preview`
- `POST /v1/analyze`
- `POST /v1/stripe-checkout`
- `POST /v1/stripe-result`
- `POST /mcp`

Each row has an identifier, vendor label, current and renewal unit prices and seat counts, billing period in months, renewal date, and notice deadline. Use decimal strings for money, uppercase ISO 4217 currency, and real ISO dates. Results are arithmetic scenarios; confirm renewal terms and notice requirements from your signed contract.

## Payment setup

The Worker pays to `PAY_TO` at the provided EVM address. Set a SaladFinder Stripe secret as the `STRIPE_SECRET_KEY` Worker secret before advertising Stripe as active. Stripe access currently requires account reauthentication. Manual payment options are listed on the live `/payments` page; do not send until the amount and network are confirmed.

## Market context

Small teams report tracking renewals in spreadsheets and receiving unexpected subscription price changes: [small-business renewal tracking discussion](https://www.reddit.com/r/smallbusinessesowners/comments/1w0qp51/how_do_small_businesses_track_monthly/) and [surprise SaaS increases discussion](https://www.reddit.com/r/smallbusiness/comments/1q4zc16/how_do_you_guys_deal_with_surprise_saas_price/). Dedicated contract and SaaS renewal products already exist, including commercial renewal trackers such as [TermUp](https://www.termup.io/). This service is a stateless comparison for a supplied export or renewal quote, not a replacement for a contract repository or alert system.

## License

MIT. See [LICENSE](LICENSE).
