/* Vercel serverless function — POST /api/draft
 * Receives { notes, today } and returns the planning draft JSON. */
const { generateDraft } = require('./_draftCore.js');

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Use POST.' });
    return;
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const notes = (body.notes || '').trim();
    if (!notes) { res.status(400).json({ error: 'No notes provided.' }); return; }
    const today = body.today || new Date().toISOString().slice(0, 10);
    const draft = await generateDraft(notes, today);
    res.status(200).json(draft);
  } catch (e) {
    res.status(500).json({ error: e.message || 'Draft generation failed.' });
  }
};
