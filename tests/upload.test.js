import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { inspect } from "node:util"
import test, { beforeEach } from "node:test"
import sharp from "sharp"
import { S3Client } from "@aws-sdk/client-s3"
import upload from "../api/upload.js"
import share from "../api/s.js"
import { createResponse } from "./helpers/response.js"

beforeEach((t) => {
  const original = { ...process.env }
  Object.assign(process.env, {
    R2_ACCOUNT_ID: "a".repeat(32),
    R2_ACCESS_KEY_ID: "test",
    R2_SECRET_ACCESS_KEY: "private-test-value",
    R2_BUCKET: "cards",
    R2_PUBLIC_URL: "https://images.example.com",
  })
  t.after(() => {
    process.env = original
  })
})

function fixture(width = 920, height = 480) {
  return sharp({
    create: { width, height, channels: 3, background: "#123456" },
  })
}

async function request(body, method = "POST") {
  const response = createResponse()
  await upload(
    { method, headers: { origin: "https://gmx.io" }, body },
    response,
  )
  return response
}

test("uploaded cards resolve to stored JPEG bytes in every preview", async (t) => {
  const objects = new Map()
  t.mock.method(
    S3Client.prototype,
    "send",
    async function ({ input }, { abortSignal }) {
      const { hostname } = await this.config.endpoint()
      assert.equal(hostname, `${"a".repeat(32)}.r2.cloudflarestorage.com`)
      assert.ok(abortSignal instanceof AbortSignal)
      objects.set(input.Key, input)
    },
  )
  for (const format of ["png", "jpeg", "webp"]) {
    const body = Buffer.concat([
      await fixture()
        .withExif({ IFD0: { Copyright: "private" } })
        .toFormat(format)
        .toBuffer(),
      Buffer.from("trailing"),
    ])
    const response = await request(body)
    assert.equal(response.statusCode, 200)
    const result = JSON.parse(response.body)
    assert.match(result.id, /^r2j[0-9a-f]{32}$/)
    const stored = objects.get(new URL(result.image).pathname.slice(1))
    assert.equal(stored.Bucket, "cards")
    assert.equal(stored.ContentType, "image/jpeg")
    assert.equal(stored.CacheControl, "public, max-age=31536000, immutable")
    const metadata = await sharp(stored.Body).metadata()
    assert.equal(metadata.format, "jpeg")
    assert.equal(metadata.exif, undefined)
    assert.equal(stored.Body.includes("trailing"), false)
    assert.ok(Math.abs(result.version - Date.now() / 1000) < 60)
    const decoded = await sharp(stored.Body)
      .raw()
      .toBuffer({ resolveWithObject: true })
    assert.equal(decoded.info.width, 920)
    assert.equal(decoded.info.height, 480)
    assert.ok(Math.abs(decoded.data[0] - 0x12) <= 3)
    for (const page of [undefined, "rewards", "wrapped"]) {
      const preview = createResponse()
      await share(
        { query: { id: result.id, page, ref: "MiXeD_Code" } },
        preview,
      )
      const image = preview.body.match(
        /property="og:image" content="([^"]+)"/,
      )[1]
      assert.equal(image, result.image)
      assert.match(
        preview.body,
        /property="og:image:type" content="image\/jpeg"/,
      )
    }
  }
  assert.equal(objects.size, 3)
})

function noise(width, height, strength = 255) {
  const pixels = randomBytes(width * height * 3).map((byte) => byte % strength)
  return sharp(Buffer.from(pixels), { raw: { width, height, channels: 3 } })
}

test("a grainy 1200x630 card is stored under WhatsApp's 600 KB limit", async (t) => {
  let stored
  t.mock.method(S3Client.prototype, "send", async ({ input }) => {
    stored = input.Body
  })
  const body = await noise(1200, 630, 24).jpeg({ quality: 95 }).toBuffer()
  assert.ok((await sharp(body).png().toBuffer()).length > 600 * 1000)
  assert.equal((await request(body)).statusCode, 200)
  assert.ok(stored.length < 600 * 1000, `${stored.length} bytes`)
})

test("QR codes on cards survive re-encoding", async (t) => {
  let stored
  t.mock.method(S3Client.prototype, "send", async ({ input }) => {
    stored = input.Body
  })
  const modules = randomBytes(40 * 40).map((byte) => (byte % 2) * 255)
  const body = await sharp(Buffer.from(modules), {
    raw: { width: 40, height: 40, channels: 1 },
  })
    .resize(200, 200, { kernel: "nearest" })
    .toColourspace("srgb")
    .jpeg({ quality: 95 })
    .toBuffer()
  assert.equal((await request(body)).statusCode, 200)
  const [before, after] = await Promise.all(
    [body, stored].map((image) => sharp(image).raw().toBuffer()),
  )
  assert.equal(after.length, before.length)
  const maxDifference = before.reduce(
    (max, value, i) => Math.max(max, Math.abs(value - after[i])),
    0,
  )
  assert.ok(maxDifference < 16, `pixels differ by up to ${maxDifference}`)
})

test("transparent areas are stored as black", async (t) => {
  let stored
  t.mock.method(S3Client.prototype, "send", async ({ input }) => {
    stored = input.Body
  })
  const transparent = sharp({
    create: { width: 64, height: 64, channels: 4, background: "#ffffff00" },
  })
  for (const format of ["png", "webp"]) {
    const body = await transparent.clone().toFormat(format).toBuffer()
    assert.equal((await request(body)).statusCode, 200)
    const { channels } = await sharp(stored).stats()
    assert.equal(channels.length, 3)
    assert.ok(
      channels.every(({ max }) => max <= 2),
      format,
    )
  }
})

test("invalid and oversized uploads cannot persist objects", async (t) => {
  let stored = 0
  t.mock.method(S3Client.prototype, "send", async () => {
    stored++
  })
  const hugeImage = await fixture(2001, 2000).png().toBuffer()
  const dir = await mkdtemp(join(tmpdir(), "share-upload-"))
  t.after(() => rm(dir, { recursive: true }))
  const imagePath = join(dir, "card.png")
  await fixture().png().toFile(imagePath)
  const animated = await sharp(
    [await fixture().png().toBuffer(), await noise(920, 480).png().toBuffer()],
    { join: { animated: true } },
  )
    .webp()
    .toBuffer()
  const incompressible = await noise(2000, 1900)
    .jpeg({ quality: 40 })
    .toBuffer()
  assert.ok(incompressible.length < 2 * 1024 * 1024)
  const truncated = (await noise(920, 480).jpeg().toBuffer()).subarray(0, 50000)
  for (const [body, method, status] of [
    [Buffer.from("bad"), "GET", 405],
    [undefined, "POST", 400],
    [Buffer.alloc(0), "POST", 400],
    [{ image: "bad" }, "POST", 400],
    [imagePath, "POST", 400],
    [Buffer.from("bad"), "POST", 400],
    [truncated, "POST", 400],
    [Buffer.alloc(2 * 1024 * 1024 + 1), "POST", 413],
    [hugeImage, "POST", 400],
    [animated, "POST", 415],
    [incompressible, "POST", 413],
    [
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>',
      ),
      "POST",
      415,
    ],
  ]) {
    const response = await request(body, method)
    assert.equal(response.statusCode, status)
    assert.equal(response.getHeader("Cache-Control"), "no-store")
  }
  assert.equal(stored, 0)
})

test("a missing R2 setting rejects the upload before anything is sent", async (t) => {
  t.mock.method(console, "error", () => {})
  const send = t.mock.method(S3Client.prototype, "send", async () => {})
  const body = await fixture().png().toBuffer()
  for (const name of [
    "R2_ACCOUNT_ID",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET",
    "R2_PUBLIC_URL",
  ]) {
    const value = process.env[name]
    delete process.env[name]
    assert.equal((await request(body)).statusCode, 503, name)
    process.env[name] = value
  }
  assert.equal(send.mock.callCount(), 0)
})

test("storage failures never return a usable share ID or disclose credentials", async (t) => {
  const log = t.mock.method(console, "error", () => {})
  t.mock.method(S3Client.prototype, "send", async () => {
    throw new Error("private-test-value")
  })
  const body = await fixture().png().toBuffer()
  const response = await request(body)
  assert.equal(response.statusCode, 503)
  assert.equal(response.body, "Image storage unavailable")
  assert.equal(log.mock.callCount(), 1)
  assert.doesNotMatch(
    inspect(log.mock.calls[0].arguments),
    /private-test-value/,
  )
})
