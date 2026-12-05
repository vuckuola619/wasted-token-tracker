# Security Policy

## Supported Versions

| Version | Supported          |
|---------|-------------------|
| 1.4.x   | Current release    |
| 1.3.x   | Previous release   |
| 1.2.x   | Security patches   |
| < 1.2   | Not supported      |

## Architecture Security Model

Wasted Token Tracker is designed with **security-by-default** principles:

### Data Privacy
- **No PII Collection** -- Only reads token counts, model names, and file sizes
- **Local processing** -- Session analytics are processed locally. Pricing and exchange-rate lookups use external services; configured webhooks can transmit selected usage summaries.
- **No API Keys Required** -- Reads session files directly from disk
- **No Telemetry** -- Zero tracking, zero analytics, zero call-home
- **Data Minimization** -- Project names are sanitized to basenames only
- **Right to Erasure** -- `DELETE /api/cache` purges all in-memory data

### Authentication
- **Bearer Token Auth** -- Auto-generated 32-byte hex token, persisted at `~/.wasted-token-tracker/auth-secret`
- **Mandatory API auth** -- Every API except `/api/health` requires authentication, including on loopback bindings shared by multiple OS users.
- **Host and origin checks** -- Browser requests are additionally protected against cross-site access and DNS rebinding.
- **Credential handling** -- Bearer tokens are never included in served HTML or accepted in URLs. Dashboard users supply the token themselves.

### Network Security
- **Single Egress Point** -- Only fetches LiteLLM pricing from `raw.githubusercontent.com` and ECB exchange rates from `api.frankfurter.dev`
- **Network egress** -- Some pricing operations have destination checks; webhook destinations are user-configurable and are not covered by a universal egress allowlist.
- **Localhost-Only Binding** -- Server binds to `127.0.0.1` by default
- **Rate Limiting** -- 120 requests/minute per IP (sliding window, persisted across restarts)
- **SSE Connection Limit** -- Maximum 50 concurrent streaming connections
- **Webhook destinations** -- Administrators should configure only trusted destinations. Webhook URLs currently accept HTTP(S); destination restrictions and secret handling require further hardening.

### Input Validation
- **Parameter Allowlisting** -- All query params validated against known values
- **Path Traversal Protection** -- Triple-layered: full URL decode, regex check, `resolve()` containment
- **URL Length Limit** -- Maximum 2048 characters
- **Body Size Limit** -- 64KB max for PUT/POST request bodies
- **CSV Injection Prevention** -- Export data sanitized against formula injection (`=`, `+`, `-`, `@`)
- **Token Count Validation** -- SOC 2 CC8.1 data integrity gate clamps absurd values

### HTTP Security Headers
All responses include:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Content-Security-Policy` (strict policy: `script-src 'self'`; no third-party active code)
- `Referrer-Policy: no-referrer`
- `Permissions-Policy` (all features disabled)
- `Cache-Control: no-store` (API responses)

### Monitoring and Audit
- **HMAC-Chained Audit Logging** -- Every log entry is hash-chained with SHA-256 for tamper evidence
- **Log Rotation** -- Daily rotation with 7-day retention
- **No PII in Logs** -- Paths sanitized (home dir replaced with `~`), no IP addresses stored
- **Health Checks** -- `/api/live` exposes only constant liveness; `/api/health` reports authenticated system and watcher state
- **Graceful Shutdown** -- SIGTERM/SIGINT triggers orderly resource cleanup

## Reporting a Vulnerability

If you discover a security vulnerability, please report it responsibly:

1. **DO NOT** open a public GitHub issue
2. Email: [Create a private security advisory](https://github.com/vuckuola619/wasted-token-tracker/security/advisories/new)
3. Include: description, reproduction steps, and impact assessment
4. Expected response: within 48 hours

## Compliance Mapping

| Standard | Control | Status |
|----------|---------|--------|
| GDPR Art 5 | Data minimization | Implemented |
| GDPR Art 25 | Privacy by design | Implemented |
| GDPR Art 32 | Security of processing | Implemented |
| ISO 27001 A.9 | Access control | Localhost-only + Bearer auth |
| ISO 27001 A.12.4 | Audit logging | HMAC-chained JSON logs |
| ISO 27001 A.13.1 | Network security | Rate limiting + egress allowlist |
| ISO 27001 A.14.2 | Input validation | Implemented |
| SOC 2 CC6.1 | Logical access | Token-based auth |
| SOC 2 CC6.6 | Boundary protection | Rate limiting + CSP |
| SOC 2 CC7.2 | System monitoring | HMAC audit logs |
| SOC 2 CC8.1 | Data integrity | Token count validation gates |
