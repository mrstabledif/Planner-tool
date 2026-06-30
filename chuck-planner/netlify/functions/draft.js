/* Netlify function — POST /.netlify/functions/draft (mapped from /api/draft via netlify.toml)
 * Self-contained (no external imports, no npm deps) so it deploys even via
 * Netlify drag-and-drop. Reads ANTHROPIC_API_KEY from the site's environment
 * variables — the key is never sent to the browser. */

const PALETTE = [
  { id: 'pre', name: 'Pre-production' }, { id: 'shoot', name: 'Shoot' },
  { id: 'post', name: 'Post-production' }, { id: 'ppm', name: 'PPM / Prep' },
  { id: 'review', name: 'Review / Feedback' }, { id: 'travel', name: 'Travel' },
  { id: 'delivery', name: 'Delivery' }, { id: 'hold', name: 'Hold / Buffer' },
];
const PALETTE_IDS = PALETTE.map(p => p.id);

const SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    title: { type: 'string' },
    coverTitle: { type: 'string' },
    year: { type: 'string' },
    scheduleWord: { type: 'string', enum: ['SCHEDULE', 'PRODUCTION SCHEDULE'] },
    details: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] } },
    milestones: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { date: { type: 'string' }, text: { type: 'string' } }, required: ['date', 'text'] } },
    phases: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { paletteId: { type: 'string', enum: PALETTE_IDS }, name: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' } }, required: ['paletteId', 'name', 'start', 'end'] } },
  },
  required: ['title', 'coverTitle', 'year', 'scheduleWord', 'details', 'milestones', 'phases'],
};

function systemPrompt(today) {
  return [
    'You are a production planner at Chuck Studios, an Amsterdam creative studio.',
    'Turn the meeting notes into a FIRST-DRAFT production planning. Be accurate and conservative — never invent dates or facts the notes do not support.',
    `Today's date is ${today}. Resolve relative dates ("next Tuesday", "week of the 12th") against it and use it to infer the year.`,
    '',
    'Output rules:',
    '- details: use standard label/value rows where present — "product", "project name", "project number", "client poc", "account". Include a row only if you have a value (empty string if mentioned but unknown). Add extra rows for other clearly-stated details.',
    '- coverTitle: "<product> <project name>" when both known, else the project name, else "".',
    '- milestones: single-day dated events (kick-off, PPM, prep day, shoot day, presentations, feedback deadlines, sign-offs, delivery). Use UPPERCASE only when the notes do. Omit any event without a clear date.',
    '- phases: multi-day work periods. Pick the closest paletteId and give a short name:',
    PALETTE.map(p => `    ${p.id} = ${p.name}`).join('\n'),
    '  Only create a phase when start and end are clear or strongly implied; end on/after start. Omit phases you would have to guess.',
    '- scheduleWord defaults to "SCHEDULE". All dates strictly YYYY-MM-DD.',
    'If the notes are sparse, return what you can and leave the rest empty.',
  ].join('\n');
}

async function generateDraft(notes, today) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set on the server.');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: 'claude-opus-4-8',
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      output_config: { format: { type: 'json_schema', schema: SCHEMA } },
      system: systemPrompt(today),
      messages: [{ role: 'user', content: `Meeting notes:\n\n${notes}` }],
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.error && data.error.message) || `Claude API error ${res.status}`);
  const textBlock = (data.content || []).find(b => b.type === 'text');
  if (!textBlock) throw new Error('No content returned from the model.');
  return JSON.parse(textBlock.text);
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: JSON.stringify({ error: 'Use POST.' }) };
  try {
    const body = JSON.parse(event.body || '{}');
    const notes = (body.notes || '').trim();
    if (!notes) return { statusCode: 400, body: JSON.stringify({ error: 'No notes provided.' }) };
    const today = body.today || new Date().toISOString().slice(0, 10);
    const draft = await generateDraft(notes, today);
    return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(draft) };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: e.message || 'Draft generation failed.' }) };
  }
};
