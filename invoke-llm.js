// api/invoke-llm.js
// Proxy sicuro per chiamate Gemini dal frontend
// Uso: await fetch('/api/invoke-llm', { method:'POST', body: JSON.stringify({ prompt, add_context_from_internet: true }) })

export const config = { maxDuration: 60 };

async function callGemini({ prompt, useWebSearch = true }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY non configurata nelle variabili Vercel');

  const model = 'gemini-2.0-flash';
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: 2048,
      responseMimeType: 'application/json',
    },
  };

  if (useWebSearch) {
    body.tools = [{ googleSearch: {} }];
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  );

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Gemini error ${response.status}: ${err}`);
  }

  const data = await response.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Risposta Gemini vuota');
  return text;
}

export default async function handler(req, res) {
  // CORS per chiamate dal browser
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { prompt, add_context_from_internet = true } = req.body || {};
  if (!prompt) return res.status(400).json({ error: 'prompt è obbligatorio' });

  try {
    const raw = await callGemini({ prompt, useWebSearch: add_context_from_internet });
    let result;
    try {
      const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/gi, '').trim();
      result = JSON.parse(cleaned);
    } catch {
      result = raw;
    }
    return res.json({ result });
  } catch (err) {
    console.error('[invoke-llm]', err.message);
    return res.status(500).json({ error: err.message });
  }
}
