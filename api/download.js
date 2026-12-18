const { download } = require('../lib/instagram');
const { checkKey, send } = require('../lib/http');

// GET /api/download?url=<instagram post/reel/tv link>
module.exports = async (req, res) => {
  if (!checkKey(req, res)) return;
  send(res, await download(req.query.url || ''));
};
