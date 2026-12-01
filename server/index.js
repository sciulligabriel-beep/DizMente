import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
dotenv.config({ path: path.join(projectRoot, ".env") });

const app = express();
const PORT = Number(process.env.PORT || 3001);
app.use(cors());
app.use(express.json({ limit: "32kb" }));

const timeoutSignal = (ms) => AbortSignal.timeout(ms);

function normalizeUrl(value) {
  try {
    const parsed = new URL(value);
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.toString() : null;
  } catch {
    return null;
  }
}


function isPublicHttpUrl(value) {
  const url = normalizeUrl(value);
  if (!url) return false;
  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host === "::1" || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
  return true;
}

function htmlToText(html) {
  return String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<(br|\/p|\/div|\/article|\/h[1-6]|\/li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ").trim();
}

async function extractArticleFromUrl(value) {
  if (!isPublicHttpUrl(value)) throw new Error("Informe um link público válido (http ou https). Endereços locais não são permitidos.");
  const url = normalizeUrl(value);
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; DizMente/1.0)", Accept: "text/html,application/xhtml+xml" },
    redirect: "error", signal: timeoutSignal(12000),
  });
  if (!response.ok) throw new Error(`O site não permitiu a leitura da notícia (HTTP ${response.status}). Tente colar o texto da notícia.`);
  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html") && !type.includes("application/xhtml+xml")) throw new Error("O link não parece ser uma página HTML de notícia.");
  const html = (await response.text()).slice(0, 1200000);
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/<[^>]+>/g, " ").trim();
  const description = html.match(/<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']*)["'][^>]*>/i)?.[1] || "";
  const articleText = htmlToText(html).slice(0, 10000);
  const content = [title, description, articleText].filter(Boolean).join(". ").slice(0, 10000);
  if (content.length < 120) throw new Error("Não foi possível extrair texto suficiente dessa página. O site pode bloquear leitura automática.");
  return { url, title, content };
}

function decodeXml(value = "") {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const cp = Number(n);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#x([\da-f]+);/gi, (_m, n) => {
      const cp = parseInt(n, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function getXmlTag(xml, tag) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = xml.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i"));
  return match ? decodeXml(match[1]) : "";
}

function dedupeSources(sources) {
  const found = new Set();
  return sources
    .filter((source) => {
      const url = normalizeUrl(source.url);
      if (!url || found.has(url)) return false;
      found.add(url);
      source.url = url;
      return true;
    })
    .slice(0, 15);
}

const STOP_WORDS = new Set((
  "a o as os um uma uns umas de da do das dos em no na nos nas por para com sem sobre entre que qual quais quem como quando onde porque porquê e ou mas se ao aos à às é foi ser são era eram está estão estava foram teria tem têm teve haver há isso isto essa esse aquele aquela este esta estes estas aqueles aquelas ele ela eles elas seu sua seus suas muito muita muitos muitas mais menos já ainda também só não sim pode podem segundo diz disse afirma afirmou alegação notícia texto informação publicou viral circula redes sociais internet"
).split(/\s+/));

function makeSearchTerms(claim) {
  const words = String(claim)
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word.toLocaleLowerCase("pt-BR")));
  const unique = [];
  const seen = new Set();
  for (const word of words) {
    const key = word.toLocaleLowerCase("pt-BR");
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(word);
    }
    if (unique.length >= 12) break;
  }
  return unique.join(" ").trim() || String(claim).slice(0, 160).trim();
}

function classifyPublisher(publisher = "", title = "") {
  const haystack = `${publisher} ${title}`.toLocaleLowerCase("pt-BR");
  const names = [
    "aos fatos", "aosfatos", "agência lupa", "agencia lupa", "agencialupa", "lupa", "estadão verifica", "estadao verifica", "estadaoverifica",
    "uol confere", "uolconfere", "fato ou fake", "boatos.org", "afp checamos", "afp.com", "reuters fact check", "ap fact check",
    "snopes", "factcheck.org", "politifact", "checagem", "checamos", "verifica",
  ];
  return names.some((name) => haystack.includes(name.toLocaleLowerCase("pt-BR"))) || /fact.?check|desmentido/.test(haystack);
}

// Only infer a rating from an explicit headline on a recognized fact-check publisher.
// General news headlines are never treated as proof of truth or falsity.
function extractHeadlineRating(publisher = "", title = "") {
  if (!classifyPublisher(publisher, title)) return "";
  const text = String(title).toLocaleLowerCase("pt-BR");
  if (/(enganoso|enganosa|meia verdade|parcialmente verdadeiro|fora de contexto)/.test(text)) return "Enganoso / parcialmente verdadeiro (inferido do título; confira a checagem original)";
  if (/(é falso|e falso|falso que|falsa que|não é verdade|nao e verdade|boato falso|fake news|mentira que|é mentira)/.test(text)) return "Falso (inferido do título; confira a checagem original)";
  if (/(é verdade|e verdade|verdadeiro que|verdadeira que|confere que|fato: verdadeiro|informação verdadeira)/.test(text)) return "Verdadeiro (inferido do título; confira a checagem original)";
  return "";
}

async function fetchTavilySearch(claim) {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) return { sources: [], configured: false, error: "TAVILY_API_KEY não configurada." };
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      query: makeSearchTerms(claim),
      search_depth: "basic",
      topic: "general",
      max_results: 8,
      include_answer: false,
      include_raw_content: false,
      include_images: false,
      include_published_date: true,
      country: "brazil",
      language: "pt",
      include_usage: true,
    }),
    signal: timeoutSignal(18000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof data?.detail === "string" ? data.detail : Array.isArray(data?.detail) ? data.detail.map((x) => x.msg).filter(Boolean).join("; ") : data?.message;
    const safeMessage = detail || `Tavily retornou HTTP ${response.status}`;
    throw new Error(`Busca Tavily falhou: ${String(safeMessage).slice(0, 220)}`);
  }
  const sources = (data.results || []).map((item) => {
    const url = normalizeUrl(item.url);
    if (!url) return null;
    let publisher = "Fonte da web";
    try { publisher = new URL(url).hostname.replace(/^www\./, ""); } catch {}
    const title = item.title || publisher;
    const isPotentialCheck = classifyPublisher(publisher, title);
    const headlineRating = isPotentialCheck ? extractHeadlineRating(publisher, title) : "";
    return {
      kind: isPotentialCheck ? "potential_factcheck" : "web",
      url,
      title,
      publisher,
      date: item.published_date || "",
      snippet: String(item.content || item.snippet || "").slice(0, 650),
      ...(headlineRating ? { rating: headlineRating } : {}),
      score: typeof item.score === "number" ? item.score : undefined,
    };
  }).filter(Boolean);
  return { sources: dedupeSources(sources), configured: true, creditsUsed: data.usage?.credits ?? 1 };
}

async function fetchGoogleNews(query) {
  const params = new URLSearchParams({ q: query, hl: "pt-BR", gl: "BR", ceid: "BR:pt-419" });
  const response = await fetch(`https://news.google.com/rss/search?${params}`, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
      Accept: "application/rss+xml, application/xml, text/xml",
    },
    signal: timeoutSignal(14000),
  });
  if (!response.ok) throw new Error(`Google Notícias retornou HTTP ${response.status}`);
  const xml = await response.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map((match) => {
    const item = match[1];
    const title = getXmlTag(item, "title");
    const url = normalizeUrl(getXmlTag(item, "link"));
    const description = getXmlTag(item, "description").slice(0, 500);
    const date = getXmlTag(item, "pubDate");
    const sourceMatch = item.match(/<source(?:\s+url=["']([^"']+)["'])?[^>]*>([\s\S]*?)<\/source>/i);
    const publisher = sourceMatch ? decodeXml(sourceMatch[2]) : "Google Notícias";
    if (!title || !url) return null;
    return {
      kind: classifyPublisher(publisher, title) ? "potential_factcheck" : "news",
      url, title, publisher, date, snippet: description,
    };
  }).filter(Boolean);
}

async function searchFallback(claim) {
  const terms = makeSearchTerms(claim);
  const queries = [terms, `${terms} checagem fato falso verdadeiro`];
  const responses = await Promise.allSettled(queries.map((query) => fetchGoogleNews(query)));
  const sources = responses.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  const errors = responses.filter((result) => result.status === "rejected").map((result) => result.reason?.message || "Falha na busca de notícias");
  return { sources: dedupeSources(sources), errors };
}

function getGoogleReviewsSources(data) {
  const sources = [];
  for (const claimItem of data.claims || []) {
    for (const review of claimItem.claimReview || []) {
      const url = normalizeUrl(review.url);
      if (!url) continue;
      sources.push({
        kind: "factcheck",
        url,
        title: review.title || claimItem.text || "Checagem publicada",
        publisher: review.publisher?.name || "Organização de checagem",
        rating: review.textualRating || "",
        date: review.reviewDate || "",
        snippet: claimItem.text ? `Alegação cadastrada na checagem: ${claimItem.text}` : "",
      });
    }
  }
  return dedupeSources(sources);
}

async function fetchFactChecks(claim) {
  const apiKey = process.env.GOOGLE_FACT_CHECK_API_KEY?.trim();
  if (!apiKey) return { sources: [], configured: false };
  const params = new URLSearchParams({ query: claim, languageCode: "pt-BR", pageSize: "10", key: apiKey });
  const response = await fetch(`https://factchecktools.googleapis.com/v1alpha1/claims:search?${params}`, { signal: timeoutSignal(12000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || `Google Fact Check retornou HTTP ${response.status}`;
    throw new Error(String(message).slice(0, 220));
  }
  return { sources: getGoogleReviewsSources(data), configured: true };
}

function normalizeRating(rating = "") {
  const text = String(rating).toLocaleLowerCase("pt-BR");
  if (/enganos|parcial|meia verdade|misleading|half true|fora de contexto/.test(text)) return "mixed";
  if (/falso|falsa|false|fake|mentira|incorreto|incorreta|not true|não é verdade|nao e verdade/.test(text)) return "false";
  if (/verdadeir|\btrue\b|correto|correta|accurate|confere|é verdade|e verdade/.test(text) && !/falso|falsa|false|fake|enganos|parcial|not true|não é verdade|nao e verdade/.test(text)) return "true";
  return "unknown";
}

function createResult(claim, sources, integrations) {
  const publishedChecks = sources.filter((source) => source.kind === "factcheck" && source.rating);
  const headlineChecks = sources.filter((source) => source.kind === "potential_factcheck" && source.rating);
  const ratedChecks = [...publishedChecks, ...headlineChecks];
  const regularSources = sources.filter((source) => !["factcheck", "potential_factcheck"].includes(source.kind));
  const signals = ratedChecks.map((source) => normalizeRating(source.rating));
  const hasFalse = signals.includes("false");
  const hasTrue = signals.includes("true");
  const hasMixed = signals.includes("mixed") || (hasFalse && hasTrue);

  if (ratedChecks.length > 0 && !hasMixed && (hasFalse || hasTrue)) {
    const isFalse = hasFalse;
    const verdict = isFalse ? "Falso" : "Verdadeiro";
    return {
      verdict,
      signal: isFalse ? "fake" : "real",
      confidence: publishedChecks.length ? "Há avaliação publicada por uma organização de checagem" : "Indício extraído do título de uma possível checagem; requer confirmação no original",
      summary: isFalse
        ? "Foi encontrada uma possível checagem com classificação contrária à alegação. Confira o artigo original, a data e o contexto para confirmar que se trata exatamente da mesma afirmação."
        : "Foi encontrada uma possível checagem com classificação favorável à alegação. Confira o artigo original, a data e o contexto para confirmar que se trata exatamente da mesma afirmação.",
      points: ratedChecks.slice(0, 5).map((source) => `${source.publisher}: ${source.title}${source.rating ? ` — avaliação: ${source.rating}` : ""}`),
      caveats: [
        "A classificação extraída de um título é apenas um indício; a checagem completa pode ter nuances ou condições.",
        "Se houver mais de uma avaliação, confira a data e a alegação exata antes de concluir.",
      ],
    };
  }

  if (ratedChecks.length > 0 && hasMixed) {
    return {
      verdict: "Enganoso",
      signal: "mixed",
      confidence: "As avaliações encontradas são mistas ou intermediárias",
      summary: `A busca encontrou ${ratedChecks.length} possível(is) avaliação(ões), mas elas não apontam todas para a mesma conclusão. O medidor fica no centro porque o contexto precisa ser comparado.`,
      points: ratedChecks.slice(0, 5).map((source) => `${source.publisher}: ${source.title}${source.rating ? ` — avaliação: ${source.rating}` : ""}`),
      caveats: ["Leia as checagens originais para entender diferenças de contexto, data ou interpretação."],
    };
  }

  if (publishedChecks.length > 0) {
    return {
      verdict: "Checagem publicada encontrada",
      signal: "mixed",
      confidence: "Confira a classificação e o contexto na fonte original",
      summary: `A busca encontrou ${publishedChecks.length} checagem(ns) publicada(s), mas a classificação não pôde ser mapeada com segurança para Real ou Fake.`,
      points: publishedChecks.slice(0, 5).map((source) => `${source.publisher}: ${source.title}${source.rating ? ` — avaliação publicada: ${source.rating}` : ""}`),
      caveats: ["Uma checagem pode avaliar uma versão específica da alegação. Abra a publicação e confira a justificativa."],
    };
  }

  if (sources.length > 0) {
    return {
      verdict: "Fontes encontradas",
      signal: "unknown",
      confidence: "A busca encontrou referências, mas nenhuma classificação verificável correspondente",
      summary: `A pesquisa localizou ${sources.length} fonte(s) relacionada(s). Isso é um resultado útil da busca, mas a presença de notícias ou páginas não prova por si só que a alegação seja verdadeira ou falsa.`,
      points: sources.slice(0, 5).map((source) => `${source.publisher || "Fonte"}: ${source.title}${source.date ? ` (${source.date})` : ""}`),
      caveats: [
        "Esta versão não usa IA para interpretar o conteúdo completo das páginas.",
        "Compare fontes independentes, datas, autoria e documentos originais; a classificação fica inconclusiva quando não há uma checagem correspondente.",
      ],
    };
  }

  return {
    verdict: "Nenhuma fonte encontrada",
    signal: "unknown",
    confidence: "A busca não retornou referências utilizáveis",
    summary: "Não foi possível recuperar fontes nesta tentativa. Isso não demonstra que a alegação seja verdadeira ou falsa; tente uma frase menor ou mais específica.",
    points: ["Nenhuma fonte direta foi extraída nesta tentativa."],
    caveats: ["A busca tem cobertura limitada e pode falhar temporariamente. Use os links de busca manual para ampliar a verificação."],
  };
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    tavilyConfigured: Boolean(process.env.TAVILY_API_KEY?.trim()),
    webSearchConfigured: Boolean(process.env.TAVILY_API_KEY?.trim()),
    freeSearchAvailable: true,
    fallbackSearchAvailable: true,
    factCheckConfigured: Boolean(process.env.GOOGLE_FACT_CHECK_API_KEY?.trim()),
    aiUsed: false,
    mode: process.env.TAVILY_API_KEY?.trim() ? "Tavily gratuita + Google Notícias de reserva" : "Google Notícias de reserva (sem chave Tavily)",
  });
});

app.post("/api/analyze", async (req, res) => {
  let claim = typeof req.body?.claim === "string" ? req.body.claim.trim() : "";
  let article = null;
  if (typeof req.body?.url === "string" && req.body.url.trim()) {
    try { article = await extractArticleFromUrl(req.body.url.trim()); claim = article.content; }
    catch (error) { return res.status(422).json({ error: error.message || "Não foi possível ler esse link." }); }
  }
  if (claim.length < 8) return res.status(400).json({ error: "Cole o link de uma notícia ou informe uma afirmação." });
  if (claim.length > 10000) claim = claim.slice(0, 10000);

  const integration = { tavilyConfigured: Boolean(process.env.TAVILY_API_KEY?.trim()), tavilyUsed: false, factCheckConfigured: Boolean(process.env.GOOGLE_FACT_CHECK_API_KEY?.trim()) };
  const errors = [];
  let tavily = { sources: [], configured: integration.tavilyConfigured, creditsUsed: 0 };
  if (integration.tavilyConfigured) {
    try {
      tavily = await fetchTavilySearch(claim);
      integration.tavilyUsed = true;
      integration.tavilyCreditsUsed = tavily.creditsUsed;
    } catch (error) {
      const message = error?.message || "Falha na busca Tavily";
      errors.push(message);
      console.error("Tavily search error:", message);
    }
  }

  // O RSS do Google Notícias não precisa de chave e serve como alternativa quando Tavily não está configurada ou falha.
  let fallback = { sources: [], errors: [] };
  if (!tavily.sources.length) {
    fallback = await searchFallback(claim);
    errors.push(...fallback.errors);
  }

  let factCheck = { sources: [], configured: integration.factCheckConfigured };
  if (integration.factCheckConfigured) {
    try { factCheck = await fetchFactChecks(claim); }
    catch (error) {
      const message = error?.message || "Falha na API Google Fact Check";
      integration.factCheckError = message;
      console.error("Google Fact Check error:", message);
    }
  }

  const sources = dedupeSources([...factCheck.sources, ...tavily.sources, ...fallback.sources]);
  const answer = createResult(claim, sources, integration);
  const searchUrls = [
    `https://news.google.com/search?q=${encodeURIComponent(makeSearchTerms(claim))}&hl=pt-BR&gl=BR&ceid=BR:pt-419`,
    `https://www.google.com/search?q=${encodeURIComponent(`${claim} checagem`)}`,
  ];
  res.json({
    claim: article ? (article.title || article.url) : claim,
    article: article ? { url: article.url, title: article.title } : undefined,
    ...answer,
    sources,
    searchUrls,
    integrations: {
      ...integration,
      searchWorked: sources.length > 0,
      fallbackUsed: fallback.sources.length > 0,
      searchError: errors.length ? [...new Set(errors)].slice(0, 2).join("; ") : undefined,
    },
    checkedAt: new Date().toISOString(),
    disclaimer: "Versão sem IA paga: pesquisa web com franquia gratuita da Tavily e alternativa pelo Google Notícias. O sistema não consegue consultar literalmente toda a internet e não infere que uma notícia é verdadeira ou falsa apenas pelo número de resultados. Confira as fontes originais e o contexto.",
  });
});

const distPath = path.join(projectRoot, "dist");
app.use(express.static(distPath));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(distPath, "index.html"), (error) => {
    if (error) res.status(404).send("Frontend não compilado. Execute npm run build.");
  });
});

app.listen(PORT, () => {
  console.log(`DizMente disponível em http://localhost:${PORT}`);
  console.log(`Tavily Search API: ${process.env.TAVILY_API_KEY?.trim() ? "configurada" : "não configurada; será usada a busca de reserva quando necessário"}`);
  console.log(`Google Fact Check API: ${process.env.GOOGLE_FACT_CHECK_API_KEY?.trim() ? "configurada (opcional)" : "não configurada (opcional)"}`);
  console.log("IA paga: desativada; a análise é baseada em fontes e regras conservadoras.");
});
