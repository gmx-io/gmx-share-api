import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { runInNewContext } from "node:vm"
import share from "../api/s.js"
import { createResponse } from "./helpers/response.js"

const TRADE = {
  title: "GMX | Decentralized Perpetual Exchange",
  description:
    "Trade spot or perpetual BTC, ETH, AVAX and other top cryptocurrencies with up to 50x leverage directly from your wallet on Arbitrum and Avalanche.",
}
const REWARDS = {
  title: "GMX Season 1: Your perp trading fees come back to you",
  description:
    "Trade on GMX and a share of your fees comes back in esGMX and GT. Every 1x returns 12% of your fees. Staking, volume and boosts raise your multiplier.",
  shortDescription:
    "Your trading fees come back in esGMX and GT. Every 1x returns 12% of your fees.",
}
const WRAPPED = {
  title: "GMX Wrapped 2026: My year of trading on GMX",
  description:
    "See how my 2026 on GMX went, then open your own GMX Wrapped 2026.",
}
const PAGES = {
  Trade: {
    seo: TRADE,
    imageAlt: "GMX trading share card",
    destination: "https://app.gmx.io/#/trade",
  },
  Rewards: {
    page: "rewards",
    seo: REWARDS,
    imageAlt: "GMX Rewards referral card",
    destination: "https://gmx.io/rewards",
  },
  Wrapped: {
    page: "wrapped",
    seo: WRAPPED,
    imageAlt: "GMX Wrapped 2026 card",
    destination: "https://app.gmx.io/wrapped",
  },
}
const FALLBACK_IMAGE = "https://gmx.io/og.png"
const UPLOADED_IMAGE =
  "https://res.cloudinary.com/gmx/image/upload/gmx/Card42.jpg"

async function renderShare(query, headers = {}) {
  const response = createResponse()
  await share({ method: "GET", headers, query }, response)
  return response
}

function assertPage(
  response,
  {
    seo = TRADE,
    imageUrl = FALLBACK_IMAGE,
    imageType = "image/png",
    imageAlt = "GMX decentralized perpetual exchange",
    canonicalUrl,
    redirectUrl,
  },
) {
  assert.equal(response.statusCode, 200)
  assert.equal(response.ended, true)
  assert.equal(response.getHeader("Content-Type"), "text/html; charset=utf-8")
  assert.equal(response.getHeader("Access-Control-Allow-Origin"), "*")
  assert.equal(
    response.getHeader("Access-Control-Allow-Credentials"),
    undefined,
  )

  const html = response.body
  const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1]
  assert.ok(head, "Metadata must be present in the initial HTML head")
  assert.ok(html.indexOf("</head>") < html.indexOf("<script>"))
  const metadata = new Map()
  for (const [tag] of head.matchAll(/<meta\b[^>]*>/g)) {
    const name = tag.match(/(?:name|property)="([^"]+)"/)?.[1]
    if (!name) continue
    assert.equal(metadata.has(name), false, `Duplicate metadata: ${name}`)
    metadata.set(name, tag.match(/content="([^"]*)"/)?.[1])
  }

  assert.equal(head.match(/<title>(.*?)<\/title>/)?.[1], seo.title)
  const expected = {
    title: seo.title,
    description: seo.description,
    "og:type": "website",
    "og:site_name": "GMX",
    "og:title": seo.title,
    "og:description": seo.shortDescription ?? seo.description,
    "og:url": canonicalUrl,
    "og:image": imageUrl,
    "og:image:type": imageType,
    "og:image:alt": imageAlt,
    "twitter:card": "summary_large_image",
    "twitter:site": "@gmx_io",
    "twitter:title": seo.title,
    "twitter:description": seo.shortDescription ?? seo.description,
    "twitter:image": imageUrl,
    "twitter:image:alt": imageAlt,
  }
  for (const [name, value] of Object.entries(expected)) {
    assert.equal(metadata.get(name), value, name)
  }
  assert.doesNotMatch(html, /(?:og|twitter):image:(?:width|height)/)
  assert.doesNotMatch(html, /\/gmx\/\.jpg/)

  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  assert.equal(scripts.length, 1)
  const window = { location: { href: "" } }
  let scheduled = false
  runInNewContext(scripts[0][1], {
    window,
    setTimeout(callback, delay) {
      scheduled = true
      assert.equal(delay, 100)
      callback()
    },
  })
  assert.equal(scheduled, true)
  assert.equal(window.location.href, redirectUrl)
  assert.equal(
    html.match(/<noscript>\s*<a href="([^"]+)"/)?.[1],
    redirectUrl.replace(/&/g, "&amp;"),
  )
}

test("Rewards image links expose the approved copy and referral in raw HTML", async () => {
  const response = await renderShare({
    id: "Card42",
    ref: "MiXeD_Code",
    page: "rewards",
  })
  assertPage(response, {
    seo: REWARDS,
    imageUrl: UPLOADED_IMAGE,
    imageType: "image/jpeg",
    imageAlt: "GMX Rewards referral card",
    canonicalUrl:
      "https://share.gmx.io/api/s?id=Card42&amp;ref=MiXeD_Code&amp;page=rewards",
    redirectUrl: "https://gmx.io/rewards?ref=MiXeD_Code",
  })
})

test("Wrapped image links expose the Wrapped copy and redirect to the Wrapped page with the referral", async () => {
  const response = await renderShare({
    id: "Card42",
    ref: "MiXeD_Code",
    page: "wrapped",
  })
  assertPage(response, {
    seo: WRAPPED,
    imageUrl: UPLOADED_IMAGE,
    imageType: "image/jpeg",
    imageAlt: "GMX Wrapped 2026 card",
    canonicalUrl:
      "https://share.gmx.io/api/s?id=Card42&amp;ref=MiXeD_Code&amp;page=wrapped",
    redirectUrl: "https://app.gmx.io/wrapped?ref=MiXeD_Code",
  })
})

const R2_ID = "r2j0123456789abcdef0123456789abcdef"
const R2_PNG_ID = "r20123456789abcdef0123456789abcdef"

function setR2PublicUrl(value) {
  if (value === undefined) delete process.env.R2_PUBLIC_URL
  else process.env.R2_PUBLIC_URL = value
}
const originalR2PublicUrl = process.env.R2_PUBLIC_URL
afterEach(() => setR2PublicUrl(originalR2PublicUrl))

test("R2 links preview new uploads as JPEG and older ones as PNG on every page", async () => {
  setR2PublicUrl("https://images.example.com")
  for (const [id, extension, imageType] of [
    [R2_ID, "jpg", "image/jpeg"],
    [R2_PNG_ID, "png", "image/png"],
  ]) {
    for (const { page, seo, imageAlt, destination } of Object.values(PAGES)) {
      assertPage(await renderShare({ id, ref: "MiXeD_Code", page }), {
        seo,
        imageUrl: `https://images.example.com/gmx/${id}.${extension}`,
        imageType,
        imageAlt,
        canonicalUrl: `https://share.gmx.io/api/s?id=${id}&amp;ref=MiXeD_Code${
          page ? `&amp;page=${page}` : ""
        }`,
        redirectUrl: `${destination}?ref=MiXeD_Code`,
      })
    }
  }
})

test("R2 links keep their copy and redirect when R2_PUBLIC_URL is unusable", async (t) => {
  t.mock.method(console, "error", () => {})
  for (const value of [
    undefined,
    "",
    "images.example.com",
    "http://images.example.com",
    "https://images.example.com/gmx",
  ]) {
    setR2PublicUrl(value)
    for (const { page, seo, destination } of Object.values(PAGES)) {
      assertPage(await renderShare({ id: R2_ID, ref: "MiXeD_Code", page }), {
        seo,
        canonicalUrl: `https://share.gmx.io/api/s?id=${R2_ID}&amp;ref=MiXeD_Code${
          page ? `&amp;page=${page}` : ""
        }`,
        redirectUrl: `${destination}?ref=MiXeD_Code`,
      })
    }
  }
})

test("legacy IDs use LEGACY_IMAGE_BASE_URL when it is set", async (t) => {
  const original = process.env.LEGACY_IMAGE_BASE_URL
  t.after(() => {
    if (original === undefined) delete process.env.LEGACY_IMAGE_BASE_URL
    else process.env.LEGACY_IMAGE_BASE_URL = original
  })
  process.env.LEGACY_IMAGE_BASE_URL = "https://legacy.example.com/cards/"
  const { body } = await renderShare({ id: "Card42" })
  assert.ok(
    body.includes(
      'property="og:image" content="https://legacy.example.com/cards/Card42.jpg"',
    ),
  )
})

test("IDs that only resemble R2 IDs keep the legacy image", async () => {
  setR2PublicUrl("https://images.example.com")
  for (const id of [
    "r2abc",
    ...[R2_ID, R2_PNG_ID].flatMap((r2Id) => [
      r2Id.slice(0, -1),
      `${r2Id}0`,
      `x${r2Id}`,
      r2Id.toUpperCase(),
    ]),
  ]) {
    const { body } = await renderShare({ id })
    assert.ok(
      body.includes(
        `property="og:image" content="https://res.cloudinary.com/gmx/image/upload/gmx/${id}.jpg"`,
      ),
      id,
    )
  }
})

test("Wrapped dare links pass the shared card, guess score, trader type and utm_source to the Wrapped page", async () => {
  const response = await renderShare({
    id: "Card42",
    ref: "MiXeD_Code",
    page: "wrapped",
    card: "closing",
    score: "3-5",
    type: "nightOwl",
    utm_source: "wrapped2026",
  })
  assertPage(response, {
    seo: WRAPPED,
    imageUrl: UPLOADED_IMAGE,
    imageType: "image/jpeg",
    imageAlt: "GMX Wrapped 2026 card",
    canonicalUrl:
      "https://share.gmx.io/api/s?id=Card42&amp;ref=MiXeD_Code&amp;page=wrapped&amp;card=closing&amp;score=3-5&amp;type=nightOwl",
    redirectUrl:
      "https://app.gmx.io/wrapped?ref=MiXeD_Code&card=closing&score=3-5&type=nightOwl&utm_source=wrapped2026",
  })
})

test("Wrapped links forward utm_source only when it is exactly wrapped2026", async () => {
  for (const utm_source of [
    "Wrapped2026",
    "wrapped2026 ",
    "wrapped2026\n",
    "wrapped2027",
    "wrapped",
    "",
    ["wrapped2026"],
    ["wrapped2026", "wrapped2026"],
    { value: "wrapped2026" },
  ]) {
    assertPage(
      await renderShare({ ref: "MiXeD_Code", page: "wrapped", utm_source }),
      {
        seo: WRAPPED,
        canonicalUrl:
          "https://share.gmx.io/api/s?ref=MiXeD_Code&amp;page=wrapped",
        redirectUrl: "https://app.gmx.io/wrapped?ref=MiXeD_Code",
      },
    )
  }
  assertPage(
    await renderShare({ page: "wrapped", utm_source: "wrapped2026" }),
    {
      seo: WRAPPED,
      canonicalUrl: "https://share.gmx.io/api/s?page=wrapped",
      redirectUrl: "https://app.gmx.io/wrapped?utm_source=wrapped2026",
    },
  )
})

test("Wrapped links drop unusable cards, scores and trader types", async () => {
  for (const [value, score] of [
    [undefined, undefined],
    ["", ""],
    [null, null],
    [["closing"], ["3-5"]],
    [
      ["closing", "volume"],
      ["3-5", "1-5"],
    ],
    [{}, {}],
    [42, 35],
    ["Night Owl", "6-5"],
    ["win-rate", "3-0"],
    ["closing\n", "3-5\n"],
    ["closing<script>", "3 of 5"],
    ["a".repeat(33), "6-6"],
    ["closing&ref=EVIL", "3-5&ref=EVIL"],
  ]) {
    assertPage(
      await renderShare({
        id: "Card42",
        page: "wrapped",
        card: value,
        score,
        type: value,
      }),
      {
        seo: WRAPPED,
        imageUrl: UPLOADED_IMAGE,
        imageType: "image/jpeg",
        imageAlt: "GMX Wrapped 2026 card",
        canonicalUrl: "https://share.gmx.io/api/s?id=Card42&amp;page=wrapped",
        redirectUrl: "https://app.gmx.io/wrapped",
      },
    )
  }
})

test("Wrapped scores pass from 0 of 5 to 5 of 5 without leading zeros", async () => {
  for (const [score, expected] of [
    ["0-5", "0-5"],
    ["5-5", "5-5"],
    ["03-05", "3-5"],
  ]) {
    assertPage(await renderShare({ page: "wrapped", score }), {
      seo: WRAPPED,
      canonicalUrl: `https://share.gmx.io/api/s?page=wrapped&amp;score=${expected}`,
      redirectUrl: `https://app.gmx.io/wrapped?score=${expected}`,
    })
  }
})

test("Trade and Rewards links ignore Wrapped card, score, trader type and utm_source", async () => {
  for (const [page, redirectUrl, canonicalUrl] of [
    [
      undefined,
      "https://app.gmx.io/#/trade?ref=MiXeD_Code",
      "https://share.gmx.io/api/s?id=Card42&amp;ref=MiXeD_Code",
    ],
    [
      "rewards",
      "https://gmx.io/rewards?ref=MiXeD_Code",
      "https://share.gmx.io/api/s?id=Card42&amp;ref=MiXeD_Code&amp;page=rewards",
    ],
  ]) {
    const response = await renderShare({
      id: "Card42",
      ref: "MiXeD_Code",
      page,
      card: "closing",
      score: "3-5",
      type: "nightOwl",
      utm_source: "wrapped2026",
    })
    assertPage(response, {
      seo: page ? REWARDS : TRADE,
      imageUrl: UPLOADED_IMAGE,
      imageType: "image/jpeg",
      imageAlt: page ? "GMX Rewards referral card" : "GMX trading share card",
      canonicalUrl,
      redirectUrl,
    })
  }
})

test("existing image links and unknown or ambiguous pages retain Trade behavior", async () => {
  for (const page of [
    undefined,
    "unknown",
    "Rewards",
    "rewards ",
    "Wrapped",
    "wrapped ",
    "constructor",
    "__proto__",
    ["rewards"],
    ["wrapped"],
    ["rewards", "rewards"],
    ["rewards", "trade"],
    ["wrapped", "rewards"],
    { value: "rewards" },
    42,
    null,
  ]) {
    const response = await renderShare({
      id: "Card42",
      ref: "MiXeD_Code",
      page,
    })
    assertPage(response, {
      imageUrl: UPLOADED_IMAGE,
      imageType: "image/jpeg",
      imageAlt: "GMX trading share card",
      canonicalUrl: "https://share.gmx.io/api/s?id=Card42&amp;ref=MiXeD_Code",
      redirectUrl: "https://app.gmx.io/#/trade?ref=MiXeD_Code",
    })
  }
})

for (const [name, { page, seo, imageAlt, destination }] of Object.entries(
  PAGES,
)) {
  const pageQuery = page ? `page=${page}` : ""

  test(`${name} uses the PNG fallback for every unusable ID`, async () => {
    for (const id of [
      undefined,
      "",
      null,
      [],
      ["Card42"],
      ["A", "B"],
      {},
      42,
      true,
      "_-/<>?\"'& \n",
    ]) {
      assertPage(await renderShare({ id, page, ref: "MiXeD_Code" }), {
        seo,
        canonicalUrl: `https://share.gmx.io/api/s?ref=MiXeD_Code${
          pageQuery && `&amp;${pageQuery}`
        }`,
        redirectUrl: `${destination}?ref=MiXeD_Code`,
      })
    }
  })

  test(`${name} omits unusable referral parameters with and without images`, async () => {
    for (const ref of [
      undefined,
      "",
      null,
      [],
      ["Referral"],
      ["A", "B"],
      {},
      42,
      true,
      "-/<>?\"'& \n",
    ]) {
      for (const id of [undefined, "Card42"]) {
        assertPage(await renderShare({ id, ref, page }), {
          seo,
          ...(id
            ? { imageUrl: UPLOADED_IMAGE, imageType: "image/jpeg", imageAlt }
            : {}),
          canonicalUrl: id
            ? `https://share.gmx.io/api/s?id=Card42${pageQuery && `&amp;${pageQuery}`}`
            : `https://share.gmx.io/api/s${pageQuery && `?${pageQuery}`}`,
          redirectUrl: destination,
        })
      }
    }
  })
}

test("an absent query object still returns a complete Trade preview", async () => {
  for (const query of [undefined, null, {}]) {
    assertPage(await renderShare(query), {
      canonicalUrl: "https://share.gmx.io/api/s",
      redirectUrl: "https://app.gmx.io/#/trade",
    })
  }
})

test("query payloads are sanitized without changing fixed destinations or injecting markup", async () => {
  const response = await renderShare({
    id: '../Ca-rd_42"&<>',
    ref: 'MiXeD_Code\"><script>alert(1)</script>',
    page: "https://evil.example/rewards",
    url: "https://evil.example",
  })
  assertPage(response, {
    imageUrl: UPLOADED_IMAGE,
    imageType: "image/jpeg",
    imageAlt: "GMX trading share card",
    canonicalUrl:
      "https://share.gmx.io/api/s?id=Card42&amp;ref=MiXeD_Codescriptalert1script",
    redirectUrl: "https://app.gmx.io/#/trade?ref=MiXeD_Codescriptalert1script",
  })
  assert.doesNotMatch(response.body, /evil\.example|<script>alert|\.\.\//)
  assert.doesNotMatch(response.body, /&(?:ref|page)=/)
})

test("crawler metadata is public even with an unrelated Origin", async () => {
  assertPage(
    await renderShare(
      { page: "rewards" },
      { origin: "https://crawler.example" },
    ),
    {
      seo: REWARDS,
      canonicalUrl: "https://share.gmx.io/api/s?page=rewards",
      redirectUrl: "https://gmx.io/rewards",
    },
  )
})
