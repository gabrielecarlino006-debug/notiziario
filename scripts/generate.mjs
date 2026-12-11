// Raccoglie notizie da fonti gratuite e fa scrivere a Claude articoli originali in italiano.
// Nessuna dipendenza: serve Node 20+ e la variabile ANTHROPIC_API_KEY.
import { readFile, writeFile } from 'node:fs/promises';

// Piano gratuito: Google Gemini (chiave da aistudio.google.com, senza carta). In alternativa ANTHROPIC_API_KEY.
const GEMINI_KEY = process.env.GEMINI_API_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const GEMINI_MODELS = (process.env.GEMINI_MODELS || 'gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.6-flash').split(',');
const PER_CAT = Number(process.env.ARTICLES_PER_CATEGORY || 5);
const OUT = new URL('../docs/articles.json', import.meta.url);
if (!GEMINI_KEY && !ANTHROPIC_KEY) { console.error('Manca GEMINI_API_KEY'); process.exit(1); }
let MODEL = GEMINI_KEY ? GEMINI_MODELS[0] : 'claude-haiku-5-5';

const gn = (q, name) => ({ name, gnews: true,
  url: 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:2d') + '&hl=it&gl=IT&ceid=IT:it' });

const CATS = {
  geo:  'Geopolitica',
  eco:  'Politica & economia',
  mkt:  'Mercati',
  fin:  'Manovre & bilancio',
  gov:  'Governi',
  corp: 'Aziende: M&A, cause, scandali',
};
// Solo fonti gratuite (Google News riporta anche testate italiane e internazionali aperte).
const FEEDS = [
  ['geo', { name: 'ANSA Mondo', url: 'https://www.ansa.it/sito/notizie/mondo/mondo_rss.xml' }],
  ['geo', { name: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' }],
  ['geo', { name: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml' }],
  ['geo', { name: 'CNBC World', url: 'https://www.cnbc.com/id/100727362/device/rss/rss.html' }],
  ['geo', gn('geopolitica OR NATO OR Ucraina OR "Medio Oriente" OR Cina OR sanzioni', 'Google News')],
  ['geo', gn('site:reuters.com world', 'Reuters')],
  ['eco', { name: 'ANSA Economia', url: 'https://www.ansa.it/sito/notizie/economia/economia_rss.xml' }],
  ['eco', { name: 'ANSA Politica', url: 'https://www.ansa.it/sito/notizie/politica/politica_rss.xml' }],
  ['eco', { name: 'BBC Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' }],
  ['eco', { name: 'The Guardian Business', url: 'https://www.theguardian.com/business/rss' }],
  ['eco', gn('economia OR inflazione OR PIL OR occupazione', 'Google News')],
  ['eco', gn('site:imf.org', 'FMI')],
  ['mkt', { name: 'CNBC Finance', url: 'https://www.cnbc.com/id/10000664/device/rss/rss.html' }],
  ['mkt', { name: 'MarketWatch', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories' }],
  ['mkt', { name: 'Investing.com', url: 'https://www.investing.com/rss/news.rss' }],
  ['mkt', { name: 'BCE', url: 'https://www.ecb.europa.eu/rss/press.html' }],
  ['mkt', { name: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_all.xml' }],
  ['mkt', gn('Borsa OR "Piazza Affari" OR spread OR BTP OR "Wall Street" OR petrolio', 'Google News')],
  ['mkt', gn('site:marketscreener.com', 'MarketScreener')],
  ['mkt', gn('site:milanofinanza.it', 'Milano Finanza')],
  ['fin', gn('manovra OR "legge di bilancio" OR "debito pubblico" OR deficit OR MEF', 'Google News')],
  ['fin', gn('site:mef.gov.it OR site:dt.mef.gov.it', 'MEF')],
  ['fin', gn('"Commissione europea" OR "patto di stabilità" OR Eurogruppo conti pubblici', 'Google News')],
  ['gov', { name: 'Politico Europe', url: 'https://www.politico.eu/feed/' }],
  ['gov', gn('governo OR "Consiglio dei ministri" OR Meloni OR "Casa Bianca" OR Bruxelles vertice', 'Google News')],
  ['gov', gn('site:euronews.com politics OR business', 'Euronews')],
  ['gov', gn('Trump OR Congresso dazi amministrazione', 'Google News')],
  ['corp', gn('fusione OR acquisizione OR OPA OR OPS OR risiko società quotata', 'Google News')],
  ['corp', gn('merger OR acquisition OR takeover OR buyout billion', 'Google News')],
  ['corp', gn('causa OR "class action" OR sanzione OR antitrust OR Consob OR SEC azienda', 'Google News')],
  ['corp', gn('lawsuit OR "class action" OR antitrust OR "SEC charges" company', 'Google News')],
  ['corp', gn('scandalo OR frode OR "falso in bilancio" OR bancarotta OR "insider trading" azienda', 'Google News')],
  ['corp', gn('fraud OR scandal OR "accounting irregularities" OR "short seller" company', 'Google News')],
  ['corp', { name: 'CNBC Business', url: 'https://www.cnbc.com/id/10001147/device/rss/rss.html' }],
];

const BLOCK = /\b(omicid\w*|femminicid\w*|accoltell\w*|rapin\w*|stupr\w*|incidente stradale|cadavere|sparatoria|meteo|oroscopo|gossip|calcio|serie a|champions|gp di)\b/i;

const decode = s => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const text = s => decode(decode(s || '')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (block, t) => { const m = block.match(new RegExp('<' + t + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + t + '>', 'i')); return m ? m[1] : ''; };

async function getFeed(f) {
  const r = await fetch(f.url, { headers: { 'user-agent': 'Mozilla/5.0 NotiziarioBot' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const xml = await r.text();
  const blocks = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || [];
  const out = [];
  for (const b of blocks.slice(0, 25)) {
    let title = text(tag(b, 'title'));
    let link = text(tag(b, 'link')) || (b.match(/<link[^>]*href="([^"]+)"/i) || [])[1] || '';
    let source = f.name;
    let snippet = text(tag(b, 'description') || tag(b, 'summary') || tag(b, 'content'));
    if (f.gnews) {
      const s = text(tag(b, 'source'));
      if (s) source = s;
      if (title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
      snippet = '';
    }
    const ts = Date.parse(text(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'))) || 0;
    if (!title || !/^https?:\/\//.test(link)) continue;
    if (snippet.toLowerCase().startsWith(title.toLowerCase().slice(0, 40))) snippet = '';
    out.push({ title, link, source, snippet: snippet.slice(0, 500), ts });
  }
  return out;
}

async function llm(prompt) {
  if (GEMINI_KEY) {
    for (const m of GEMINI_MODELS) {
      for (let i = 0; i < 3; i++) {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
          method: 'POST',
          headers: { 'x-goog-api-key': GEMINI_KEY, 'content-type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 8000, temperature: 0.4 } }),
        });
        if (r.ok) {
          const j = await r.json();
          MODEL = m;
          return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
        }
        console.error('Gemini', m, r.status, (await r.text()).slice(0, 200));
        if (r.status === 404 || r.status === 400) break;           // modello non disponibile: prova il prossimo
        await new Promise(s => setTimeout(s, 20000 * (i + 1)));    // limite di richieste: attendi
      }
    }
    throw new Error('Gemini non disponibile');
  }
  for (let i = 0; i < 3; i++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 8000, messages: [{ role: 'user', content: prompt }] }),
    });
    if (r.ok) { const j = await r.json(); return j.content.map(c => c.text || '').join(''); }
    console.error('API', r.status, (await r.text()).slice(0, 300));
    await new Promise(s => setTimeout(s, 3000 * (i + 1)));
  }
  throw new Error('API non disponibile');
}

const PROMPT = (cat, items) => `Sei il redattore di un notiziario economico-politico italiano (stile Sole 24 Ore).
Sezione: "${cat}". Qui sotto trovi titoli ed estratti raccolti oggi da fonti diverse, numerati.

Compito: scegli le ${PER_CAT} storie più importanti per un lettore interessato a geopolitica, politica economica, mercati e finanza (se più notizie parlano dello stesso fatto, uniscile in un solo articolo). Per ognuna scrivi un articolo ORIGINALE in italiano, con parole tue.

Regole rigide:
- Usa SOLO informazioni presenti nei titoli e negli estratti forniti. Non inventare numeri, citazioni, date o nomi. Se le informazioni sono scarse, scrivi un articolo breve e dillo con onestà ("al momento le fonti riferiscono solo che…").
- Non copiare frasi dalle fonti: riformula. Niente citazioni testuali lunghe.
- Tono neutro e fattuale. NESSUN consiglio di investimento, nessun "conviene comprare/vendere". Per cause, scandali e fusioni riporta i fatti e distingui accuse da fatti accertati.
- Ogni articolo: titolo (max 90 caratteri), sommario (1 frase), corpo (2-4 paragrafi brevi), e "fonti": i numeri degli elementi realmente usati.
- Salta cronaca nera, sport, gossip.

Rispondi SOLO con JSON valido, senza testo prima o dopo, in questo formato:
[{"titolo":"…","sommario":"…","corpo":["paragrafo 1","paragrafo 2"],"fonti":[1,4]}]

Elementi:
${items.map((x, i) => `${i + 1}. [${x.source}] ${x.title}${x.snippet ? ' — ' + x.snippet : ''}`).join('\n')}`;

function parseJson(s) {
  const a = s.indexOf('['), b = s.lastIndexOf(']');
  return JSON.parse(s.slice(a, b + 1));
}

const all = {};
const health = {};
await Promise.all(FEEDS.map(async ([cat, f]) => {
  try { const r = await getFeed(f); (all[cat] ||= []).push(...r); health[f.name + ' ' + cat] = r.length; }
  catch (e) { health[f.name + ' ' + cat] = 'errore: ' + e.message; }
}));
console.log('Fonti:', health);

const since = Date.now() - 40 * 3600e3;
const today = new Date().toISOString();
const fresh = [];
for (const cat of Object.keys(CATS)) {
  const seen = new Set();
  const items = (all[cat] || [])
    .filter(x => (!x.ts || x.ts > since) && !BLOCK.test(x.title))
    .sort((a, b) => b.ts - a.ts)
    .filter(x => { const k = x.title.toLowerCase().replace(/\W+/g, ' ').slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 45);
  if (items.length < 3) { console.log('Poche notizie per', cat); continue; }
  if (fresh.length) await new Promise(s => setTimeout(s, 8000)); // rispetta i limiti del piano gratuito
  try {
    const arts = parseJson(await llm(PROMPT(CATS[cat], items)));
    for (const a of arts) {
      const fonti = [...new Set((a.fonti || []).map(n => items[n - 1]).filter(Boolean))].map(x => ({ testata: x.source, titolo: x.title, url: x.link }));
      if (!a.titolo || !Array.isArray(a.corpo) || !fonti.length) continue;
      fresh.push({
        id: 'a' + Math.abs([...(cat + a.titolo)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)).toString(36),
        cat, titolo: String(a.titolo), sommario: String(a.sommario || ''), corpo: a.corpo.map(String), fonti, data: today,
      });
    }
  } catch (e) { console.error('Errore sezione', cat, e.message); }
}
if (!fresh.length) { console.error('Nessun articolo generato: lascio il file com’è.'); process.exit(1); }

// Conserva gli articoli degli ultimi 3 giorni
let old = [];
try { old = JSON.parse(await readFile(OUT, 'utf8')).articoli || []; } catch {}
const keep = old.filter(a => Date.parse(a.data) > Date.now() - 3 * 86400e3 && !fresh.some(f => f.id === a.id));
await writeFile(OUT, JSON.stringify({ generato: today, modello: MODEL, categorie: CATS, articoli: [...fresh, ...keep] }, null, 1));
console.log('Articoli nuovi:', fresh.length, '· conservati:', keep.length);
