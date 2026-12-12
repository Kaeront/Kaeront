export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { query } = req.query;
  const cleanQuery = String(query || '').trim();

  if (!cleanQuery || !/^[a-zA-Z0-9_-]{1,36}$/.test(cleanQuery)) {
    return res.status(400).json({ error: 'Invalid query' });
  }

  const upstreamUrl = `https://playerdb.co/api/player/minecraft/${encodeURIComponent(cleanQuery)}`;

  try {
    const response = await fetch(upstreamUrl, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Kaeront-Proxy/1.0'
      },
      signal: AbortSignal.timeout(8000)
    });

    const text = await response.text();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
    return res.status(response.status).send(text);
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      return res.status(504).json({ error: 'PlayerDB timeout' });
    }
    return res.status(502).json({ error: 'PlayerDB proxy error' });
  }
}
