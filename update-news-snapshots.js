// api/update-news-snapshots.js
// Cron job: aggiorna le notizie ogni ora su Supabase via Gemini
// Configurato in vercel.json: schedule "0 * * * *"

export const config = { maxDuration: 120 };

const ASSET_CLASSES = ['forex', 'commodities', 'crypto', 'stocks', 'bonds'];

function getSession() {
  const h = new Date().getUTCHours();
  if (h >= 23 || h < 7) return 'Asia';
  if (h >= 7 && h < 12) return 'Londra';
  if (h >= 12 && h < 21) return 'New York';
  return 'Pre-mercato';
}

async function callGemini(prompt) {
  const apiKey = process.env.GEMINI_API_KEY;
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        tools: [{ googleSearch: {} }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 2000, responseMimeType: 'application/json' },
      }),
    }
  );
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

export default async function handler(req, res) {
  const auth = req.headers['authorization'];
  const secret = process.env.CRON_SECRET;
  if (secret && auth !== `Bearer ${secret}`) return res.status(401).json({ error: 'Unauthorized' });

  const { createClient } = await import('@supabase/supabase-js');
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  const today = new Date().toISOString().split('T')[0];
  const results = [];

  for (const asset of ASSET_CLASSES) {
    try {
      const prompt = `Oggi è ${today}. Cerca sul web le ultime notizie finanziarie su: ${asset}.
Rispondi SOLO con JSON valido (no backtick):
{"asset_class":"${asset}","summary":"...","news":[{"title":"...","summary":"...","source":"...","impact":"high|medium|low","direction":"bullish|bearish|neutral","affected_assets":["..."],"short_term_impact":"...","medium_term_impact":"...","published_at":"... ore fa"}],"key_insights":["..."]}
Massimo 6 notizie. Solo notizie delle ultime 24 ore. In italiano.`;

      const raw = await callGemini(prompt);
      const parsed = JSON.parse(raw.replace(/```json\s*/gi,'').replace(/```\s*/gi,'').trim());

      await supabase.from('market_data_snapshots').upsert({
        tab_id: `news_${asset}`,
        data: parsed,
        session: getSession(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'tab_id' });

      results.push({ asset, status: 'ok', count: parsed.news?.length || 0 });
    } catch (err) {
      results.push({ asset, status: 'error', error: err.message });
    }
  }

  return res.json({ success: true, timestamp: new Date().toISOString(), results });
}
