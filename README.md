# GMX Share

This repo provides image uploads and link previews for GMX trading, Rewards referral and GMX Wrapped 2026 cards.

### Running Locally

Use Node.js 24, matching the deployed runtime and `.nvmrc`, and install dependencies with `yarn install`.

Copy the content of `.env.example` to `.env.local` using the following command:

```bash
cp .env.example .env.local
```

Update `.env.local` with the R2 settings, then run `yarn develop` with the Vercel CLI installed. Keep R2 credentials server-side and scope them to the share bucket.

### Share URL contract

The frontend uploads its rendered card as binary bytes to `POST /api/upload` with `Content-Type: application/octet-stream`. New images are stored in Cloudflare R2. The response retains the existing fields:

```json
{
  "image": "https://share-images.gmx.io/gmx/r2j0123456789abcdef0123456789abcdef.jpg",
  "version": 1794223560,
  "id": "r2j0123456789abcdef0123456789abcdef"
}
```

Use the returned `id` in a share URL:

```text
https://share.gmx.io/api/s?id=IMAGE_ID&ref=REFERRAL_CODE&page=rewards
```

| `page`                        | Browser destination                            |
| ----------------------------- | ---------------------------------------------- |
| Exact string `rewards`        | `https://gmx.io/rewards?ref=REFERRAL_CODE`     |
| Exact string `wrapped`        | `https://app.gmx.io/wrapped?ref=REFERRAL_CODE` |
| Missing, unknown, or repeated | `https://app.gmx.io/#/trade?ref=REFERRAL_CODE` |

Wrapped links may also carry the shared card and the dare: `&card=CARD&score=KNOWN-TOTAL&type=TRADER_TYPE`. `card` and `type` must be 1–32 letters (the gmx-interface enum values, e.g. `closing`, `nightOwl`); `score` must be `KNOWN-TOTAL` with `0 < TOTAL <= 5` and `KNOWN <= TOTAL` (leading zeros are dropped). Each usable one is added to the Wrapped destination after `ref`, in that order; unusable ones are dropped, and other pages ignore them. Wrapped links also forward `utm_source=wrapped2026` last, for app analytics; any other `utm_source` value is dropped, and `og:url` leaves it out. The image ID is never passed to the destination: the uploaded image appears only in the link preview.

Existing `/api/s?id=IMAGE_ID&ref=REFERRAL_CODE` links retain their Trade destination and preview copy. Referral codes preserve casing; only letters, numbers, and underscores survive sanitization. Image IDs retain only letters and numbers. Repeated or non-string IDs and referral codes are treated as missing. An unusable referral code omits the destination's `?ref` parameter.

The initial HTML contains Open Graph and X metadata before the client-side redirect runs. A `<noscript>` link reaches the same destination. `og:url` identifies the share page using only usable `id`, usable `ref`, recognized `page`, and for Wrapped usable `card`, `score`, and `type` parameters, with HTML-escaped query separators.

New IDs use `r2j` followed by 32 lowercase hexadecimal characters. Their previews use `R2_PUBLIC_URL/gmx/IMAGE_ID.jpg` with `image/jpeg`. IDs with `r2` followed by 32 lowercase hexadecimal characters are older PNG uploads and keep `R2_PUBLIC_URL/gmx/IMAGE_ID.png` with `image/png`. Other IDs retain `https://res.cloudinary.com/gmx/image/upload/gmx/IMAGE_ID.jpg` with `image/jpeg`. Missing, empty, non-string, or fully sanitized-away IDs use the generic `https://gmx.io/og.png` asset with `image/png`. All cases keep the selected destination, referral code, and appropriate copy, including the approved Rewards title and full/short descriptions when `page=rewards` and the Wrapped title and description when `page=wrapped`. Image alt text describes the selected card or generic GMX image. Dimensions are omitted because uploaded cards can have different sizes.

Uploads accept static PNG, JPEG, and WebP images up to 2 MiB and 4,000,000 pixels. Images are decoded and re-encoded as JPEG at quality 95, removing metadata and trailing payloads; transparent areas become black. The stored JPEG must also fit within 2 MiB. WhatsApp asks for preview images under 600 KB; 1200×630 cards fit, but the API does not enforce that limit. Invalid bytes return 400, unsupported formats return 415, oversized byte payloads return 413, and unsupported methods return 405. Storage or configuration failures return 503 without a share ID. If `R2_PUBLIC_URL` is missing or invalid, share pages for R2 IDs log the error and use the generic image, keeping their copy and redirect. `version` is the upload time in Unix seconds, not an R2 object version. Objects use random IDs and immutable cache headers.

### Upload CORS

Upload requests and preflights allow these HTTPS origins:

- `https://gmx.io`
- `https://www.gmx.io`
- `https://app.gmx.io`
- `https://gmx-interface.pages.dev` and its preview subdomains
- `https://gmx-interface-home.pages.dev` and its preview subdomains

Origins must be complete, serialized HTTPS origins without credentials, non-default ports, paths (including a trailing slash), query strings, or fragments. Preview hosts must match the exact hostname or a dot-delimited subdomain. Only approved origins receive a matching `Access-Control-Allow-Origin`; upload responses include `Vary: Origin`. Requests without `Origin` are handled safely. Share HTML remains public so crawlers can read it without an `Origin` header.

### Verification

Run `yarn test` (or `npm test`) on Node.js 24. The built-in Node test runner uses at most three workers and needs no live credentials. Tests cover uploads and their resulting share URLs, rejected files, storage failures, metadata, redirects, fallback images, query parameters, escaping, CORS origins, and preflights.

### R2 deployment

1. Create a dedicated R2 Standard bucket. Do not enable automatic expiration: existing share links must retain their images.
2. Connect a public custom domain such as `share-images.gmx.io` to the bucket in the same Cloudflare account as the domain's zone. Keep `r2.dev` disabled. Allow unauthenticated image GETs by social crawlers, with no login, hotlink restriction, or interactive challenge. Configure caching for JPEGs and PNGs.
3. Create an R2 Object Read & Write token restricted to this bucket. Add `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, and `R2_PUBLIC_URL` to the Vercel preview environment. `R2_PUBLIC_URL` must be an HTTPS origin, with no path, query, credentials, or fragment. Use a separate bucket and domain for preview uploads.
4. Before enabling uploads, configure a Vercel WAF rate limit on POST `/api/upload` across every project hostname, including deployment URLs. The production rule allows 100 requests per IP in a fixed 60-second window. A Cloudflare-only rule on `share.gmx.io` can be bypassed through Vercel deployment URLs unless those are separately protected. CORS is not upload authorization. Per-IP limits do not cap distributed abuse; monitor storage, writes, and 503s and keep an operational upload-block rule available.
5. Deploy a preview and upload a real Trade card, a Rewards card and a Wrapped card. Verify the returned image is publicly readable as `image/jpeg`, the share pages contain the correct image URL, referral casing and destinations survive, and preflights work from the production and preview origins. Verify an existing `r2` link still shows its PNG and old IDs still select the legacy image source. Check oversized uploads and storage failures. Verify the WAF returns 429 for excess uploads without blocking OPTIONS or crawler GETs.
6. Add the production R2 settings and deploy this API before any frontend changes. No frontend change is required for the existing upload/share contract. Verify Copy link and Share on X on production and inspect a social preview.

R2 stores only new uploads until the legacy export is complete. To move historical images, first restore Cloudinary access and enumerate every public ID. Export the JPEG representation used by existing links, preserve each filename as `IMAGE_ID.jpg`, and verify counts and samples. Confirm no legacy ID matches the `r2` or `r2j` + 32-hex formats before cutover. Set `LEGACY_IMAGE_BASE_URL` to the HTTPS directory containing the exported JPEGs only after the export is complete. With that variable unset, old links continue using Cloudinary and remain broken while its cloud is disabled. Never silently route missing legacy objects to the new bucket.

For rollback, block new POST uploads in the firewall while keeping share pages and R2 image reads available. Reverting to code that predates R2 URL support or `r2j` IDs breaks the preview image of every link issued since; retain the R2 reader and its environment settings when reverting upload changes. Keep the Cloudinary account and exports until historical links have been verified.

Setup references: [R2 custom domains](https://developers.cloudflare.com/r2/buckets/public-buckets/), [R2 S3 client](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/), [Vercel WAF rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting).

### Deployment order

Deploy the Wrapped support **before** enabling the `wrapped2026` flag in `gmx-io/gmx-interface` PR #3462 (ECO-95), which builds `page=wrapped` links.
