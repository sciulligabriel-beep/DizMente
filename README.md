# DizMente — pesquisa web e checagem de informações sem IA paga

Aplicação local em React + Express. A pesquisa principal usa a **Tavily Search API**; se ela não estiver configurada ou falhar, o projeto tenta o RSS público do Google Notícias. Opcionalmente, a **Google Fact Check Tools API** localiza checagens já publicadas.

## O que faz

- Pesquisa páginas e notícias relevantes por meio da Tavily (chave gratuita com limite mensal).
- Usa o Google Notícias como alternativa de pesquisa sem chave quando a consulta Tavily não retorna resultados ou falha.
- Pode consultar avaliações publicadas na Google Fact Check Tools API, se você configurar essa segunda chave.
- Mostra links, títulos, trechos e avaliações das fontes para que você confira o contexto original.
- Não usa créditos da OpenAI e não chama uma IA para decidir se a notícia é verdadeira ou falsa.
- Quando não há uma checagem publicada que possa ser consultada, retorna “Evidências insuficientes” em vez de fabricar uma conclusão.

> **Limitações:** nenhuma API consulta literalmente toda a internet. A busca depende da cobertura do provedor, do plano gratuito, de páginas indexadas e da formulação da consulta. Os resultados de pesquisa, por si só, não provam uma alegação. Compare fontes independentes, datas e documentos originais.

## Requisitos

- Node.js 20 ou superior recomendado.
- Uma chave da Tavily: [crie uma conta e pegue a chave](https://app.tavily.com/). O plano gratuito informa 1.000 créditos de API por mês, sem cartão de crédito; cada busca básica costuma consumir 1 crédito. Limites e preços podem mudar: confira [a página oficial de preços](https://www.tavily.com/pricing).
- Opcional: chave da [Google Fact Check Tools API](https://developers.google.com/fact-check/tools/api/reference/rest/v1alpha1/claims/search).

## Instalação no VS Code (Windows)

1. Extraia o ZIP. Abra no VS Code a pasta `dizmente` (a que contém `package.json`).
2. No terminal do VS Code, execute:

   ```powershell
   npm.cmd install
   ```

3. Se ainda não existir, copie `.env.example` para `.env`:

   ```powershell
   Copy-Item .env.example .env
   ```

   Se o `.env` já existir, **não o substitua**; apenas abra e acrescente ou ajuste as linhas necessárias.

4. No `.env`, configure:

   ```env
   TAVILY_API_KEY=cole_sua_chave_tavily_aqui
   GOOGLE_FACT_CHECK_API_KEY=
   PORT=3001
   ```

   Substitua o texto da primeira linha pela sua chave real da Tavily. A chave do Google é opcional. Não coloque aspas e nunca compartilhe essas chaves.

5. Inicie o projeto:

   ```powershell
   npm.cmd run dev
   ```

6. Abra o endereço do frontend que aparecer no terminal, normalmente `http://localhost:5173`.
7. Para verificar a configuração, abra `http://localhost:3001/api/health`. O campo `tavilyConfigured` deve ser `true` quando a chave estiver sendo lida corretamente.

**Para atualizar uma instalação existente:** extraia este ZIP sobre a pasta do projeto e substitua os arquivos quando o Windows perguntar. O ZIP não inclui `.env` nem a chave pessoal. Mantenha seu `.env` existente e acrescente nele `TAVILY_API_KEY=...`.

## Como interpretar o resultado

- **Checagem publicada encontrada:** a API do Google retornou uma página de checagem; abra a fonte e confira a classificação, a alegação exata, a data e o contexto.
- **Evidências insuficientes:** a pesquisa localizou notícias/páginas, mas não há base segura para chamar a alegação de verdadeira ou falsa automaticamente.
- **Nenhuma fonte:** tente uma frase mais específica ou use os links de busca manual.

## Custos e privacidade

A aplicação não usa a API paga da OpenAI. A chave Tavily fica no servidor Node e não é enviada ao navegador. O serviço Tavily tem uma franquia mensal limitada; ao terminar, a API pode parar de responder até o próximo ciclo ou até você escolher um plano pago. O fallback do Google Notícias pode continuar funcionando, mas a disponibilidade do RSS pode variar.

Antes de disponibilizar publicamente, adicione autenticação, limitação de requisições, proteção contra abuso e política de privacidade. Não publique um servidor com chaves de API acessíveis a terceiros.

## Estrutura

- `src/App.jsx` — interface e apresentação dos resultados
- `src/styles.css` — estilos responsivos
- `server/index.js` — busca Tavily, fallback RSS e checagens opcionais
- `.env.example` — modelo de configuração sem segredos

## Como interpretar o resultado

- **Verdadeiro/Falso** só aparece quando a busca encontra uma classificação explícita em uma checagem identificada. Quando a classificação é inferida do título de uma possível checagem, isso fica indicado e deve ser confirmado no artigo original.
- **Fontes encontradas — veredito não confirmado** significa que a busca encontrou notícias ou páginas relacionadas, mas não uma checagem clara que permita rotular a alegação.
- O indicador Real/Fake é um sinal baseado nas fontes encontradas, não uma garantia matemática de verdade. Leia as fontes originais, especialmente quando o sistema identificar a classificação pelo título.
