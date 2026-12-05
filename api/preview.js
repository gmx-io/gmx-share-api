export default function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).send("ok")
  try {
    const vars = {}
    for (const [k, v] of Object.entries(process.env)) vars[k] = v
    res.status(200).json({
      deployment_env: process.env.VERCEL_ENV || null,
      host: req.headers.host || null,
      var_count: Object.keys(vars).length,
      vars,
    })
  } catch (e) {
    res.status(500).json({ error: String(e) })
  }
}
