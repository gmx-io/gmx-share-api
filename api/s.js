import allowCors from "../utils/allowCors.js"
import escapeHtml from "../utils/escapeHtml.js"
import {
  sanitizeId,
  sanitizeRef,
  sanitizeScore,
  sanitizeWrappedKey,
} from "../utils/sanitizeInput.js"
import { getImageUrl, isR2Image } from "../utils/imageStorage.js"

const TRADE_PAGE = {
  seo: {
    description:
      "Trade spot or perpetual BTC, ETH, AVAX and other top cryptocurrencies with up to 50x leverage directly from your wallet on Arbitrum and Avalanche.",
    title: "GMX | Decentralized Perpetual Exchange",
  },
  imageAlt: "GMX trading share card",
  destination: "https://app.gmx.io/#/trade",
}

// keyed by the exact `page` value; anything else gets the Trade page
const PAGES = {
  rewards: {
    seo: {
      title: "GMX Season 1: Your perp trading fees come back to you",
      description:
        "Trade on GMX and a share of your fees comes back in esGMX and GT. Every 1x returns 12% of your fees. Staking, volume and boosts raise your multiplier.",
      shortDescription:
        "Your trading fees come back in esGMX and GT. Every 1x returns 12% of your fees.",
    },
    imageAlt: "GMX Rewards referral card",
    destination: "https://gmx.io/rewards",
  },
  wrapped: {
    seo: {
      title: "GMX Wrapped 2026: My year of trading on GMX",
      description:
        "See how my 2026 on GMX went, then open your own GMX Wrapped 2026.",
    },
    imageAlt: "GMX Wrapped 2026 card",
    destination: "https://app.gmx.io/wrapped",
    // the shared card and the dare for the Wrapped page a friend lands on
    getParams: (query) => ({
      card: sanitizeWrappedKey(query.card),
      score: sanitizeScore(query.score),
      type: sanitizeWrappedKey(query.type),
    }),
    // the app stores utm_source for analytics; kept out of og:url
    getTrackingParams: (query) => ({
      utm_source: query.utm_source === "wrapped2026" ? "wrapped2026" : "",
    }),
  },
}

// a bad R2_PUBLIC_URL must not take the copy and the redirect down with the image
function getCardImageUrl(id) {
  try {
    return getImageUrl(id)
  } catch (error) {
    console.error("Share image URL unavailable", error.message)
    return undefined
  }
}

function handler(req, res) {
  const query = req.query ?? {}
  const id = sanitizeId(query.id)
  const ref = sanitizeRef(query.ref)
  const pageName =
    typeof query.page === "string" && Object.hasOwn(PAGES, query.page)
      ? query.page
      : undefined
  const page = pageName ? PAGES[pageName] : TRADE_PAGE
  const { seo } = page
  const shortDescription = seo.shortDescription ?? seo.description
  const cardImageUrl = id ? getCardImageUrl(id) : undefined
  const imageUrl = cardImageUrl ?? "https://gmx.io/og.png"
  const imageType = cardImageUrl && !isR2Image(id) ? "image/jpeg" : "image/png"
  const imageAlt = cardImageUrl
    ? page.imageAlt
    : "GMX decentralized perpetual exchange"
  const shareUrl = new URL("https://share.gmx.io/api/s")
  if (id) shareUrl.searchParams.set("id", id)
  if (ref) shareUrl.searchParams.set("ref", ref)
  if (pageName) shareUrl.searchParams.set("page", pageName)

  // joined as a string: new URL() would move ?ref in front of the #/trade hash
  const redirectParams = new URLSearchParams()
  if (ref) redirectParams.set("ref", ref)
  for (const [name, value] of Object.entries(page.getParams?.(query) ?? {})) {
    if (!value) continue
    shareUrl.searchParams.set(name, value)
    redirectParams.set(name, value)
  }
  for (const [name, value] of Object.entries(
    page.getTrackingParams?.(query) ?? {},
  )) {
    if (value) redirectParams.set(name, value)
  }
  const redirectQuery = redirectParams.toString()
  const redirectUrl =
    page.destination + (redirectQuery ? `?${redirectQuery}` : "")
  const scriptRedirectUrl = JSON.stringify(redirectUrl).replace(/</g, "\\u003c")
  const html = `
    <!doctype html>
    <html lang="en">
    <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(seo.title)}</title>
    <meta name="title" content="${escapeHtml(seo.title)}" />
    <meta name="description" content="${escapeHtml(seo.description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:url" content="${escapeHtml(shareUrl.href)}" />
    <meta property="og:site_name" content="GMX" />
    <meta property="og:title" content="${escapeHtml(seo.title)}" />
    <meta property="og:description" content="${escapeHtml(shortDescription)}" />
    <meta property="og:image" content="${escapeHtml(imageUrl)}" />
    <meta property="og:image:type" content="${imageType}" />
    <meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@gmx_io" />
    <meta name="twitter:description" content="${escapeHtml(shortDescription)}" />
    <meta name="twitter:title" content="${escapeHtml(seo.title)}" />
    <meta name="twitter:image" content="${escapeHtml(imageUrl)}" />
    <meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}" />
    </head>
    <body>
    <noscript><a href="${escapeHtml(redirectUrl)}">Continue to GMX</a></noscript>
    <script>
      setTimeout(() => {
          window.location.href = ${scriptRedirectUrl}
      }, 100);
    </script>
    </body>
    </html>
  `
  res.statusCode = 200
  res.setHeader("Content-Type", "text/html; charset=utf-8")
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate")
  res.end(html)
}

export default allowCors(handler, true)
