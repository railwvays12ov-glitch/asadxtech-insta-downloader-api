// Shared HTTP helpers: API key check + clean JSON responses.
// API key environment variable API_KEY se aati hai. Header x-api-key
// ya query ?key= dono chalenge.

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'x-api-key, content-type');
}

function checkKey(req, res) {
  cors(res);
  const expected = String(process.env.API_KEY || '').trim();
  if (!expected) {
    res.status(500).json({ ok: false, developer: 'Asad Rajar', error: { code: 'no_api_key', message: 'API_KEY is not set on the server' } });
    return false;
  }
  const given = String((req.headers && req.headers['x-api-key']) || (req.query && req.query.key) || '').trim();
  if (given !== expected) {
    res.status(401).json({ ok: false, developer: 'Asad Rajar', error: { code: 'unauthorized', message: 'Invalid or missing API key' } });
    return false;
  }
  return true;
}

function send(res, result, cacheSeconds = 0) {
  cors(res);
  if (cacheSeconds > 0 && result.ok) {
    res.setHeader('Cache-Control', `public, s-maxage=${cacheSeconds}, stale-while-revalidate=60`);
  }
  res.status(result.ok ? 200 : (result.status || 502)).json({ developer: 'Asad Rajar', ...result });
}

module.exports = { checkKey, send, cors };
