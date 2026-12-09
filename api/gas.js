const ALLOWED_ACTIONS = new Set([
  'loginUser',
  'loginSupplier',
  'logoutSession',
  'getAllPortalData',
  'getSupplierOrders',
  'saveNewDN',
  'sendSupplierEmailNotif',
  'saveMasterPart',
  'deleteMasterPart',
  'processWhScan',
  'saveSupplierPIC',
  'addNewUser'
]);

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, message: 'Method not allowed.' });
  }

  const gasUrl = process.env.GAS_WEB_APP_URL;
  const apiSecret = process.env.GAS_API_SECRET;
  const allowedOrigin = process.env.APP_ORIGIN;
  if (!gasUrl || !apiSecret || !allowedOrigin) {
    return res.status(500).json({ success: false, message: 'API server configuration is incomplete.' });
  }

  const origin = req.headers.origin;
  if (!origin || origin !== allowedOrigin) {
    return res.status(403).json({ success: false, message: 'Origin is not allowed.' });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch (error) {
    return res.status(400).json({ success: false, message: 'Invalid JSON request body.' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) || !ALLOWED_ACTIONS.has(body.action)) {
    return res.status(400).json({ success: false, message: 'Unknown or invalid API action.' });
  }

  try {
    const upstream = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: body.action,
        payload: body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? body.payload : {},
        serverSecret: apiSecret
      })
    });
    const text = await upstream.text();
    let result;
    try {
      result = JSON.parse(text);
    } catch (error) {
      console.error('Apps Script returned a non-JSON response.');
      return res.status(502).json({ success: false, message: 'Respons server database tidak valid.' });
    }

    if (!upstream.ok) {
      return res.status(502).json({ success: false, message: 'Server database tidak dapat memproses permintaan.' });
    }
    return res.status(result.authError ? 401 : 200).json(result);
  } catch (error) {
    console.error('Apps Script API request failed:', error);
    return res.status(502).json({ success: false, message: 'Gagal terhubung ke server database.' });
  }
};
