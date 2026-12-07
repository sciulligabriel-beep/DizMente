import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
  CircleHelp,
  Clock3,
  ExternalLink,
  FileSearch,
  Globe2,
  LoaderCircle,
  Search,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";

const EXAMPLE = "A água ferve a 100 °C ao nível do mar.";

const VERDICT_META = {
  "REAL": { icon: CheckCircle2, tone: "good", label: "Real — evidências favoráveis" },
  "FAKE": { icon: XCircle, tone: "bad", label: "Fake — evidências contrárias" },
  "ENGANOSO": { icon: CircleAlert, tone: "warn", label: "Enganoso" },
  "INCONCLUSIVO": { icon: CircleHelp, tone: "neutral", label: "Inconclusivo" },
  "Verdadeiro": { icon: CheckCircle2, tone: "good", label: "Verdadeiro" },
  "Falso": { icon: XCircle, tone: "bad", label: "Falso" },
  "Enganoso": { icon: CircleAlert, tone: "warn", label: "Enganoso" },
  "Parcialmente verdadeiro": { icon: CircleAlert, tone: "warn", label: "Parcialmente verdadeiro" },
  "Não verificável com as evidências encontradas": { icon: CircleHelp, tone: "neutral", label: "Veredito não confirmado" },
  "Fontes encontradas": { icon: Globe2, tone: "neutral", label: "Fontes encontradas — veredito não confirmado" },
  "Nenhuma fonte encontrada": { icon: CircleHelp, tone: "neutral", label: "Nenhuma fonte encontrada" },
  "Checagem publicada encontrada": { icon: FileSearch, tone: "warn", label: "Checagem publicada encontrada" },
};

function getMeterState(result) {
  if (result?.signal === "real") return { position: "real", label: `Sinal: Real · confiança ${result.confidence || "não informada"}`, note: "As evidências recuperadas foram avaliadas como favoráveis à alegação. Abra as fontes para conferir o contexto." };
  if (result?.signal === "fake") return { position: "fake", label: `Sinal: Fake · confiança ${result.confidence || "não informada"}`, note: "As evidências recuperadas foram avaliadas como contrárias à alegação. Abra as fontes para conferir o contexto." };
  if (result?.signal === "mixed") return { position: "center", label: "Sinal: Enganoso", note: "A avaliação identificou contexto omitido ou informações parcialmente corretas. Confira as evidências e ressalvas." };
  if (result?.verdict === "INCONCLUSIVO") return { position: "center", label: "Sem evidências suficientes", note: "A busca não trouxe evidências suficientes para um veredito responsável." };
  const checks = (result?.sources || []).filter((source) => ["factcheck", "potential_factcheck"].includes(source.kind) && source.rating);
  const ratings = checks.map((source) => String(source.rating).toLocaleLowerCase("pt-BR"));
  if (!ratings.length) return { position: "center", label: "Sem classificação confirmada", note: "A pesquisa encontrou referências, mas não uma checagem com classificação clara. O indicador fica no centro: resultados de busca, sozinhos, não comprovam se a alegação é real ou fake." };

  const hasMixed = ratings.some((rating) => /parcial|enganos|misleading|mostly|meia verdade|contexto|out of context|half true/.test(rating));
  const hasFalse = ratings.some((rating) => /falso|falsa|false|fake|mentira|incorreto|incorreta|not true|não é verdade|pants on fire/.test(rating));
  const hasTrue = ratings.some((rating) => /verdadeir|\btrue\b|correto|correta|accurate|real/.test(rating) && !/falso|falsa|false|fake|enganos|parcial|not true|não é verdade/.test(rating));
  if (hasMixed || (hasFalse && hasTrue)) return { position: "center", label: "Resultados mistos", note: "As checagens encontradas usam avaliações diferentes ou intermediárias. Leia cada análise original antes de concluir." };
  if (hasFalse) return { position: "fake", label: "Sinal: Fake", note: "Uma checagem identificada avaliou a alegação como falsa. Se o sinal veio do título, confirme a classificação lendo a publicação original." };
  if (hasTrue) return { position: "real", label: "Sinal: Real", note: "Uma checagem identificada avaliou a alegação como verdadeira. Se o sinal veio do título, confirme a classificação lendo a publicação original." };
  return { position: "center", label: "Sinal misto", note: "As avaliações encontradas são mistas ou não podem ser mapeadas com segurança. Leia as fontes originais antes de concluir." };
}

function SourceCard({ source, index, citedUrls }) {
  const title = source.title || source.publisher || source.url;
  let hostname = "Fonte externa";
  try { hostname = new URL(source.url).hostname.replace(/^www\./, ""); } catch {}
  return (
    <a className="source-card" href={source.url} target="_blank" rel="noreferrer">
      <div className="source-number">{String(index + 1).padStart(2, "0")}</div>
      <div className="source-content">
        <div className="source-label">{citedUrls.has(source.url) ? "Usada na análise · " : ""}{source.kind === "factcheck" ? "Checagem publicada" : source.kind === "potential_factcheck" ? "Possível checagem — confira no original" : source.kind === "web" ? "Resultado da busca web" : "Notícia ou referência"} · {hostname}</div>
        <div className="source-title">{title}</div>
        {source.rating && <div className="source-rating"><span className="rating-pill">{source.kind === "factcheck" ? "Avaliação publicada" : "Indício no título"}</span> {source.rating}</div>}
        {source.date && <div className="source-date">Data: {source.date}</div>}
        {source.snippet && <div className="source-snippet">{source.snippet}</div>}
      </div>
      <ExternalLink size={17} className="source-external" />
    </a>
  );
}

export default function App() {
  const [claim, setClaim] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [health, setHealth] = useState(null);

  async function getHealth() {
    try {
      const response = await fetch("/api/health");
      if (response.ok) setHealth(await response.json());
    } catch {}
  }

  // Health is fetched once so the page stays useful even if the API is offline.
  useEffect(() => { getHealth(); }, []);

  async function analyze(event) {
    event?.preventDefault();
    const cleanClaim = claim.trim();
    const isUrl = /^https?:\/\//i.test(cleanClaim);
    if (cleanClaim.length < 8 || (isUrl && !/^https?:\/\/[^\s]+$/i.test(cleanClaim))) {
      setError("Cole um link completo (https://...) ou uma afirmação com pelo menos 8 caracteres.");
      return;
    }
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isUrl ? { url: cleanClaim } : { claim: cleanClaim }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível concluir a análise.");
      setResult(data);
    } catch (err) {
      setError(err.message || "Não foi possível conectar ao servidor. Confira se o projeto está rodando no VS Code.");
    } finally {
      setLoading(false);
    }
  }

  const meta = result ? (VERDICT_META[result.verdict] || VERDICT_META["Não verificável com as evidências encontradas"]) : null;
  const VerdictIcon = meta?.icon;
  const sources = result?.sources || [];
  const citedUrls = new Set((result?.citedSources || []).map((source) => source.url));
  const meter = result ? getMeterState(result) : null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <a href="#top" className="brand" aria-label="DizMente, início">
          <span className="brand-mark"><ShieldCheck size={22} strokeWidth={2.2} /></span>
          <span>DizMente<span className="brand-period">.</span></span>
        </a>
        <div className="topbar-right">
          <div className={`system-status ${health?.freeSearchAvailable ? "is-ready" : ""}`}>
            <span className="status-dot" />
            {health ? (health.tavilyConfigured ? "Busca web conectada" : "Busca de reserva disponível") : "Verificando integrações"}
          </div>
          <a className="top-link" href="#como-funciona">Como funciona <ArrowUpRight size={14} /></a>
        </div>
      </header>

      <main id="top" className="main-content">
        <section className="intro-section">
          <div className="eyebrow"><span className="eyebrow-line" /> CHECAGEM DE INFORMAÇÕES</div>
          <h1>Antes de acreditar,<br /><span>vale conferir.</span></h1>
          <p className="intro-copy">Cole o link de uma notícia para o DizMente tentar ler o conteúdo e pesquisar evidências em outras fontes. Se preferir, você também pode digitar uma afirmação.</p>
        </section>

        <section className="workspace" aria-label="Analisar notícia">
          <div className="input-card">
            <div className="card-heading">
              <div className="heading-icon"><FileSearch size={19} /></div>
              <div>
                <h2>Qual notícia você quer verificar?</h2>
                <p>Cole o link da notícia ou digite uma afirmação.</p>
              </div>
            </div>
            <form onSubmit={analyze}>
              <label className="sr-only" htmlFor="claim-input">Notícia ou afirmação para verificar</label>
              <textarea
                id="claim-input"
                value={claim}
                onChange={(event) => setClaim(event.target.value)}
                placeholder="https://site.com/noticia ou digite uma afirmação..."
                maxLength={4000}
                rows={6}
              />
              <div className="input-meta"><span>{claim.length}/4.000 caracteres</span><button className="example-button" type="button" onClick={() => setClaim(EXAMPLE)}>Usar exemplo</button></div>
              {error && <div className="error-message" role="alert"><CircleAlert size={17} /> <span>{error}</span></div>}
              <button className="analyze-button" type="submit" disabled={loading}>
                {loading ? <><LoaderCircle size={18} className="spin" /> Lendo notícia e pesquisando…</> : <><Search size={18} /> Verificar notícia <ArrowUpRight size={17} /></>}
              </button>
              <p className="privacy-note"><ShieldCheck size={14} /> Análise com Gemini e pesquisa web pela Tavily. Os serviços possuem limites de uso.</p>
            </form>
          </div>

          <aside className="method-card" id="como-funciona">
            <div className="method-head"><span className="method-sparkle"><Sparkles size={18} /></span><span>ANÁLISE EM CAMADAS</span></div>
            <h2>Mais contexto.<br />Menos achismo.</h2>
            <div className="method-step">
              <span className="step-icon"><Globe2 size={18} /></span>
              <div><strong>Pesquisa na web</strong><p>Pesquisa na web pela Tavily usando sua franquia gratuita. A chave fica no servidor, não no navegador.</p></div>
            </div>
            <div className="method-step">
              <span className="step-icon"><FileSearch size={18} /></span>
              <div><strong>Checagens existentes</strong><p>Destaca checagens já publicadas quando disponíveis; confirme a avaliação lendo o artigo original.</p></div>
            </div>
            <div className="method-step">
              <span className="step-icon"><Sparkles size={18} /></span>
              <div><strong>Análise com IA</strong><p>O Gemini compara a alegação com trechos recuperados pela Tavily. O resultado pode errar e deve ser conferido nas fontes originais.</p></div>
            </div>
            <div className="method-foot"><Clock3 size={15} /> A análise pode levar alguns segundos.</div>
          </aside>
        </section>

        {loading && (
          <section className="loading-card" aria-live="polite">
            <div className="loading-mark"><LoaderCircle className="spin" size={22} /></div>
            <div><strong>Lendo a notícia e pesquisando referências</strong><p>Tentando extrair o conteúdo do link e comparar com outras fontes. Alguns sites bloqueiam leitura automática.</p></div>
          </section>
        )}

        {result && !loading && (
          <section className="results-section" aria-live="polite">
            <div className="results-topline"><span>RESULTADO DA CHECAGEM</span><span className="results-date">{result.checkedAt ? new Date(result.checkedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "Agora"}</span></div>
            <article className={`verdict-card tone-${meta.tone}`}>
              <div className="verdict-icon"><VerdictIcon size={25} /></div>
              <div className="verdict-main">
                <div className="verdict-label">AVALIAÇÃO</div>
                <h2>{meta.label}</h2>
                <p>{result.summary || "Não foi possível resumir as evidências encontradas."}</p>
                {result.confidence && <div className="confidence">Base da avaliação: <strong>{result.confidence}</strong></div>}
                <div className={`truth-meter meter-${meter.position}`} aria-label={`Medidor: ${meter.label}`}>
                  <div className="meter-headline"><span>INDICADOR DE CHECAGEM</span><strong>{meter.label}</strong></div>
                  <div className="meter-track" role="img" aria-label="Escala visual de Real a Fake, com inconclusivo no centro">
                    <div className="meter-segment meter-segment-real" />
                    <div className="meter-segment meter-segment-middle" />
                    <div className="meter-segment meter-segment-fake" />
                    <div className={`meter-pointer pointer-${meter.position}`}><span /></div>
                  </div>
                  <div className="meter-labels"><span><CheckCircle2 size={13} /> REAL</span><span>INCONCLUSIVO</span><span>FAKE <XCircle size={13} /></span></div>
                  <p className="meter-note">{meter.note}</p>
                </div>
              </div>
              <div className="verdict-side"><span className="side-number">{String(sources.length).padStart(2, "0")}</span><span>referências</span></div>
            </article>

            {(result.points?.length > 0 || result.caveats?.length > 0) && (
              <div className="evidence-grid">
                {result.points?.length > 0 && <article className="detail-card"><h3><CheckCircle2 size={18} /> O que as fontes indicam</h3><ul>{result.points.map((point, index) => <li key={index}>{point}</li>)}</ul></article>}
                {result.caveats?.length > 0 && <article className="detail-card caveat-card"><h3><CircleAlert size={18} /> Pontos de atenção</h3><ul>{result.caveats.map((point, index) => <li key={index}>{point}</li>)}</ul></article>}
              </div>
            )}

            {result.article?.url && <div className="detail-card"><h3><Globe2 size={18} /> Notícia analisada</h3><p>{result.article.title || result.article.url}</p><a href={result.article.url} target="_blank" rel="noreferrer">Abrir notícia original <ExternalLink size={13} /></a></div>}
            <div className="sources-heading"><div><h2>Fontes e evidências</h2><p>As fontes aparecem com o site, trecho e classificação quando disponível. Abra para conferir o contexto original.</p></div><span className="source-count">{sources.length} {sources.length === 1 ? "fonte" : "fontes"}</span></div>
            {sources.length > 0 ? <div className="sources-list">{sources.map((source, index) => <SourceCard key={`${source.url}-${index}`} source={source} index={index} citedUrls={citedUrls} />)}</div> : <div className="no-sources"><CircleHelp size={20} /><div><strong>Nenhuma fonte direta foi retornada nesta busca</strong><p>Isso não prova que a afirmação seja verdadeira ou falsa. A busca pode estar indisponível ou não ter encontrado resultados para esses termos. Tente uma frase mais específica ou abra a busca manual.</p>{result.searchUrls?.map((url, index) => <p key={url}><a href={url} target="_blank" rel="noreferrer">{index === 0 ? "Pesquisar no Google Notícias" : "Pesquisar na web"} <ExternalLink size={13} /></a></p>)}</div></div>}
            <div className="result-disclaimer"><ShieldCheck size={17} /><p><strong>Importante:</strong> esta análise é um apoio à checagem, não uma garantia de verdade. A pesquisa não cobre literalmente toda a internet; confira datas, autoria, contexto e as fontes originais antes de compartilhar.</p></div>
            <button className="reset-button" onClick={() => { setResult(null); setError(""); setClaim(""); document.getElementById("claim-input")?.focus(); }}>Analisar outra informação <ArrowUpRight size={16} /></button>
          </section>
        )}

        {!result && !loading && (
          <section className="below-note"><div className="note-icon"><CircleHelp size={19} /></div><p><strong>Uma dica:</strong> prefira afirmações específicas, com nomes, datas ou números. Quanto mais precisa a alegação, melhor a pesquisa pode encontrar evidências relevantes.</p></section>
        )}

        <footer className="footer"><div className="footer-brand"><span className="footer-mark"><ShieldCheck size={16} /></span> DizMente.</div><span>Informação merece verificação.</span><a href="#como-funciona">Entenda a análise <ArrowUpRight size={13} /></a></footer>
      </main>
    </div>
  );
}
