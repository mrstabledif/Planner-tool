/* Shared logic for the "Draft from meeting notes" feature.
 * Calls the Claude API (claude-opus-4-8) with structured outputs so it returns
 * exactly the planning shape the app uses. Dependency-free (Node global fetch)
 * so the function deploys with no npm install. The API key is read from the
 * ANTHROPIC_API_KEY environment variable on the host — never shipped to the browser.
 *
 * CommonJS so it can be required from both the Vercel (api/draft.js) and
 * Netlify (netlify/functions/draft.js) entry points.
 */

const PALETTE = [
  { id: 'pre',      name: 'Pre-production' },
  { id: 'shoot',    name: 'Shoot' },
  { id: 'post',     name: 'Post-production' },
  { id: 'ppm',      name: 'PPM / Prep' },
  { id: 'review',   name: 'Review / Feedback' },
  { id: 'travel',   name: 'Travel' },
  { id: 'delivery', name: 'Delivery' },
  { id: 'hold',     name: 'Hold / Buffer' },
];
const PALETTE_IDS = PALETTE.map(p => p.id);

// JSON schema mirrors the app's project model (see js/app.js).
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    title: { type: 'string', description: 'Short internal name for the planning' },
    coverTitle: { type: 'string', description: 'Headline on the cover, usually "<product> <project name>". Empty string if unknown.' },
    year: { type: 'string', description: 'Four-digit year the planning mostly covers' },
    scheduleWord: { type: 'string', enum: ['SCHEDULE', 'PRODUCTION SCHEDULE'] },
    details: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        properties: { label: { type: 'string' }, value: { type: 'string' } },
        required: ['label', 'value'],
      },
    },
    milestones: {
      type: 'array',
      description: 'Single-day dated events (kick-off, PPM, presentations, sign-offs, shoot day, delivery).',
      items: {
        type: 'object', additionalProperties: false,
        properties: { date: { type: 'string', description: 'YYYY-MM-DD' }, text: { type: 'string' } },
        required: ['date', 'text'],
      },
    },
    phases: {
      type: 'array',
      description: 'Multi-day work periods rendered as coloured bands.',
      items: {
        type: 'object', additionalProperties: false,
        properties: {
          paletteId: { type: 'string', enum: PALETTE_IDS },
          name: { type: 'string' },
          start: { type: 'string', description: 'YYYY-MM-DD' },
          end: { type: 'string', description: 'YYYY-MM-DD (>= start)' },
        },
        required: ['paletteId', 'name', 'start', 'end'],
      },
    },
  },
  required: ['title', 'coverTitle', 'year', 'scheduleWord', 'details', 'milestones', 'phases'],
};

function systemPrompt(today) {
  return [
    'You are a production planner at Chuck Studios, an Amsterdam creative studio.',
    'Turn the meeting notes into a FIRST-DRAFT production planning. Be accurate and conservative — never invent dates or facts that the notes do not support.',
    `Today's date is ${today}. Resolve any relative dates ("next Tuesday", "week of the 12th", "end of the month") against it, and use that to infer the year.`,
    '',
    'Output rules:',
    '- details: use these standard label/value rows where the notes provide them — "product", "project name", "project number", "client poc", "account". Include a row only if you have a value (leave value as an empty string if mentioned but unknown). Add extra rows for any other clearly-stated detail.',
    '- coverTitle: "<product> <project name>" when both are known, else the project name, else "".',
    '- milestones: single-day dated events — kick-off, PPM, prep day, shoot day, presentations, feedback deadlines, sign-offs, final delivery. Use UPPERCASE only when the notes do (e.g. "PPM", "SHOOT"). Omit any event without a clear date.',
    '- phases: multi-day work periods (e.g. pre-production, the shoot week, post-production). Pick the closest paletteId from this set and give a short human name:',
    PALETTE.map(p => `    ${p.id} = ${p.name}`).join('\n'),
    '  Only create a phase when start and end dates are clear or strongly implied; end must be on or after start. Omit phases you would have to guess at.',
    '- scheduleWord defaults to "SCHEDULE".',
    '- All dates strictly as YYYY-MM-DD.',
    'If the notes are sparse, return what you can and leave the rest empty — a human will refine it in the app.',
  ].join('\n');
}

async function generateDraft(notes, today) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set on the server.');

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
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
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || `Claude API error ${res.status}`;
    throw new Error(msg);
  }
  // output_config.format guarantees the first text block is valid JSON matching SCHEMA
  const textBlock = (data.content || []).find(b => b.type === 'text');
  if (!textBlock) throw new Error('No content returned from the model.');
  return JSON.parse(textBlock.text);
}

module.exports = { generateDraft };
