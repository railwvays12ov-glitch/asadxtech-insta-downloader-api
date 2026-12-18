const { info } = require('../lib/instagram');
const { checkKey, send } = require('../lib/http');

// GET /api/info?url=<instagram post/reel/tv link> (same data, no media links)
module.exports = async (req, res) => {
  if (!checkKey(req, res)) return;
  send(res, await info(req.query.url || ''), 600);
};
