/**
 * Declarative category rules for TabCull.
 *
 * Valid Chrome tabGroups colors:
 * 'grey' | 'blue' | 'red' | 'yellow' | 'green' | 'pink' | 'purple' | 'cyan' | 'orange'
 *
 * To customize:
 * - Add a hostname (e.g. 'example.com') to match the domain and all its subdomains.
 * - Add a hostname + path prefix (e.g. 'google.com/maps') to match specific paths.
 * - Add optional `keywords` to catch matching tab titles when the domain isn't listed.
 */

export const FALLBACK_CATEGORY = {
  id: 'other',
  title: 'Other',
  color: 'grey'
};

export const CATEGORIES = [
  {
    id: 'email',
    title: 'Email',
    color: 'red',
    domains: [
      'mail.google.com',
      'inbox.google.com',
      'google.com/mail',
      'outlook.live.com',
      'outlook.office.com',
      'outlook.office365.com',
      'mail.yahoo.com',
      'mail.proton.me',
      'protonmail.com',
      'fastmail.com',
      'hey.com',
      'mail.zoho.com',
      'icloud.com/mail',
      'tuta.com',
      'tutanota.com',
      'gmx.com',
      'aol.com/mail'
    ],
    keywords: ['webmail', 'inbox -']
  },
  {
    id: 'calendar-tasks',
    title: 'Calendar & Tasks',
    color: 'cyan',
    domains: [
      'calendar.google.com',
      'google.com/calendar',
      'tasks.google.com',
      'keep.google.com',
      'todoist.com',
      'ticktick.com',
      'trello.com',
      'asana.com',
      'linear.app',
      'clickup.com',
      'monday.com',
      'basecamp.com',
      'cal.com',
      'calendly.com',
      'calendar.notion.so',
      'fantastical.app',
      'habitica.com',
      'rememberthemilk.com',
      'things.app',
      'wrike.com',
      'atlassian.net/jira',
      'atlassian.net/browse'
    ],
    keywords: ['kanban', 'sprint board', 'task manager']
  },
  {
    id: 'docs-sheets',
    title: 'Docs & Sheets',
    color: 'blue',
    domains: [
      'docs.google.com',
      'sheets.google.com',
      'slides.google.com',
      'drive.google.com',
      'forms.google.com',
      'notion.so',
      'notion.site',
      'coda.io',
      'airtable.com',
      'dropbox.com',
      'box.com',
      'onedrive.live.com',
      'office.com',
      'sharepoint.com',
      'atlassian.net/wiki',
      'overleaf.com',
      'miro.com',
      'figma.com',
      'canva.com',
      'excalidraw.com',
      'quip.com',
      'slite.com',
      'gitbook.io',
      'craft.do',
      'obsidian.md'
    ],
    keywords: ['google docs', 'google sheets', 'google slides', 'confluence']
  },
  {
    id: 'ai-tools',
    title: 'AI Tools',
    color: 'purple',
    domains: [
      'chatgpt.com',
      'chat.openai.com',
      'openai.com',
      'claude.ai',
      'anthropic.com',
      'gemini.google.com',
      'aistudio.google.com',
      'notebooklm.google.com',
      'perplexity.ai',
      'poe.com',
      'deepseek.com',
      'huggingface.co',
      'midjourney.com',
      'replicate.com',
      'groq.com',
      'mistral.ai',
      'cohere.com',
      'cursor.com',
      'v0.dev',
      'bolt.new',
      'lovable.dev',
      'copilot.microsoft.com',
      'grok.com',
      'x.ai',
      'elevenlabs.io',
      'runwayml.com',
      'suno.com',
      'openrouter.ai',
      'character.ai'
    ],
    keywords: []
  },
  {
    id: 'dev-cloud',
    title: 'Dev & Cloud',
    color: 'green',
    domains: [
      'github.com',
      'gitlab.com',
      'bitbucket.org',
      'stackoverflow.com',
      'stackexchange.com',
      'developer.mozilla.org',
      'developer.chrome.com',
      'npmjs.com',
      'pypi.org',
      'crates.io',
      'pkg.go.dev',
      'docs.rs',
      'devdocs.io',
      'localhost',
      '127.0.0.1',
      '0.0.0.0',
      'aws.amazon.com',
      'cloud.google.com',
      'firebase.google.com',
      'portal.azure.com',
      'azure.microsoft.com',
      'vercel.com',
      'netlify.com',
      'cloudflare.com',
      'supabase.com',
      'railway.app',
      'render.com',
      'fly.io',
      'heroku.com',
      'digitalocean.com',
      'linode.com',
      'docker.com',
      'kubernetes.io',
      'codepen.io',
      'codesandbox.io',
      'stackblitz.com',
      'replit.com',
      'svelte.dev',
      'react.dev',
      'vuejs.org',
      'vitejs.dev',
      'tailwindcss.com',
      'typescriptlang.org',
      'nodejs.org',
      'python.org',
      'rust-lang.org',
      'go.dev',
      'sentry.io',
      'datadoghq.com',
      'grafana.com',
      'postman.com',
      'regex101.com',
      'caniuse.com',
      'bundlephobia.com'
    ],
    keywords: ['pull request', 'api documentation', 'api reference']
  },
  {
    id: 'social',
    title: 'Social',
    color: 'pink',
    domains: [
      'x.com',
      'twitter.com',
      'reddit.com',
      'linkedin.com',
      'facebook.com',
      'instagram.com',
      'threads.net',
      'bsky.app',
      'mastodon.social',
      'discord.com',
      'slack.com',
      'whatsapp.com',
      'telegram.org',
      'messenger.com',
      'pinterest.com',
      'tumblr.com',
      'tiktok.com',
      'snapchat.com',
      'news.ycombinator.com',
      'lobste.rs',
      'producthunt.com',
      'meetup.com',
      'nextdoor.com'
    ],
    keywords: []
  },
  {
    id: 'video-media',
    title: 'Video & Media',
    color: 'red',
    domains: [
      'youtube.com',
      'youtu.be',
      'twitch.tv',
      'netflix.com',
      'spotify.com',
      'soundcloud.com',
      'vimeo.com',
      'disneyplus.com',
      'hulu.com',
      'primevideo.com',
      'max.com',
      'hbomax.com',
      'tv.apple.com',
      'music.apple.com',
      'podcasts.apple.com',
      'crunchyroll.com',
      'plex.tv',
      'dailymotion.com',
      'bandcamp.com',
      'mixcloud.com',
      'pocketcasts.com',
      'nebula.tv',
      'patreon.com'
    ],
    keywords: []
  },
  {
    id: 'shopping',
    title: 'Shopping',
    color: 'orange',
    domains: [
      'amazon.com',
      'amazon.co.uk',
      'amazon.ca',
      'amazon.de',
      'amazon.in',
      'amazon.co.jp',
      'google.com/shopping',
      'ebay.com',
      'aliexpress.com',
      'etsy.com',
      'walmart.com',
      'target.com',
      'bestbuy.com',
      'ikea.com',
      'newegg.com',
      'temu.com',
      'shein.com',
      'homedepot.com',
      'lowes.com',
      'costco.com',
      'wayfair.com',
      'shop.app',
      'daraz.com',
      'daraz.com.bd',
      'flipkart.com',
      'rakuten.com',
      'mercadolibre.com',
      'zalando.com',
      'asos.com',
      'zara.com',
      'nike.com',
      'adidas.com',
      'apple.com/shop',
      'store.steampowered.com'
    ],
    keywords: ['shopping cart', 'order summary']
  },
  {
    id: 'finance',
    title: 'Finance',
    color: 'yellow',
    domains: [
      'stripe.com',
      'paypal.com',
      'wise.com',
      'revolut.com',
      'venmo.com',
      'cash.app',
      'coinbase.com',
      'binance.com',
      'kraken.com',
      'robinhood.com',
      'fidelity.com',
      'vanguard.com',
      'schwab.com',
      'etrade.com',
      'chase.com',
      'bankofamerica.com',
      'wellsfargo.com',
      'citi.com',
      'capitalone.com',
      'americanexpress.com',
      'hsbc.com',
      'barclays.co.uk',
      'finance.yahoo.com',
      'google.com/finance',
      'tradingview.com',
      'investing.com',
      'marketwatch.com',
      'morningstar.com',
      'monarchmoney.com',
      'ynab.com',
      'quickbooks.intuit.com',
      'xero.com',
      'turbotax.intuit.com',
      'creditkarma.com',
      'splitwise.com'
    ],
    keywords: ['online banking', 'bank statement']
  },
  {
    id: 'news-reading',
    title: 'News & Reading',
    color: 'grey',
    domains: [
      'substack.com',
      'medium.com',
      'nytimes.com',
      'washingtonpost.com',
      'wsj.com',
      'bbc.com',
      'bbc.co.uk',
      'theguardian.com',
      'reuters.com',
      'apnews.com',
      'bloomberg.com',
      'ft.com',
      'economist.com',
      'theatlantic.com',
      'newyorker.com',
      'theverge.com',
      'techcrunch.com',
      'arstechnica.com',
      'wired.com',
      'engadget.com',
      '9to5mac.com',
      '9to5google.com',
      'macrumors.com',
      'cnn.com',
      'npr.org',
      'aljazeera.com',
      'forbes.com',
      'businessinsider.com',
      'getpocket.com',
      'readwise.io',
      'feedly.com',
      'inoreader.com',
      'goodreads.com',
      'dev.to',
      'hashnode.dev'
    ],
    keywords: []
  },
  {
    id: 'research-learn',
    title: 'Research & Learn',
    color: 'blue',
    domains: [
      'wikipedia.org',
      'scholar.google.com',
      'arxiv.org',
      'pubmed.ncbi.nlm.nih.gov',
      'semanticscholar.org',
      'researchgate.net',
      'jstor.org',
      'sciencedirect.com',
      'nature.com',
      'ieee.org',
      'acm.org',
      'coursera.org',
      'udemy.com',
      'edx.org',
      'khanacademy.org',
      'duolingo.com',
      'brilliant.org',
      'skillshare.com',
      'pluralsight.com',
      'frontendmasters.com',
      'egghead.io',
      'freecodecamp.org',
      'codecademy.com',
      'leetcode.com',
      'hackerrank.com',
      'exercism.org',
      'ocw.mit.edu',
      'wolframalpha.com',
      'quizlet.com',
      'ankiweb.net',
      'w3schools.com',
      'geeksforgeeks.org'
    ],
    keywords: ['online course', 'lecture notes', 'syllabus']
  },
  {
    id: 'travel-maps',
    title: 'Travel & Maps',
    color: 'green',
    domains: [
      'maps.google.com',
      'earth.google.com',
      'flights.google.com',
      'google.com/maps',
      'google.com/travel',
      'google.com/flights',
      'openstreetmap.org',
      'airbnb.com',
      'booking.com',
      'expedia.com',
      'hotels.com',
      'agoda.com',
      'skyscanner.com',
      'kayak.com',
      'tripadvisor.com',
      'rome2rio.com',
      'uber.com',
      'lyft.com',
      'grab.com',
      'delta.com',
      'united.com',
      'aa.com',
      'emirates.com',
      'ryanair.com',
      'amtrak.com',
      'trainline.com',
      'flightradar24.com',
      'flightaware.com',
      'lonelyplanet.com',
      'wikivoyage.org'
    ],
    keywords: ['flight booking', 'hotel booking', 'travel itinerary']
  }
];

function matchesHost(hostname, ruleHost) {
  return hostname === ruleHost || hostname.endsWith(`.${ruleHost}`);
}

function matchesDomainRule(hostname, pathname, rule) {
  const slashIndex = rule.indexOf('/');
  if (slashIndex === -1) {
    return matchesHost(hostname, rule);
  }

  const ruleHost = rule.slice(0, slashIndex);
  const rulePath = rule.slice(slashIndex).toLowerCase();
  const normalizedPath = pathname.toLowerCase();

  return (
    matchesHost(hostname, ruleHost) &&
    (normalizedPath === rulePath || normalizedPath.startsWith(`${rulePath}/`))
  );
}

function matchesKeyword(title, keyword) {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startBoundary = /^[a-z0-9]/i.test(keyword) ? '\\b' : '';
  const endBoundary = /[a-z0-9]$/i.test(keyword) ? '\\b' : '';
  return new RegExp(`${startBoundary}${escaped}${endBoundary}`, 'i').test(title);
}

/**
 * Determine which category a Chrome tab belongs to.
 * Domain/path rules are checked first; title keywords serve as a light fallback.
 */
export function categorizeTab(tab) {
  const rawUrl = tab?.url || tab?.pendingUrl || '';
  const title = (tab?.title || '').toLowerCase();

  let hostname = '';
  let pathname = '';

  try {
    const parsed = new URL(rawUrl);
    hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
    pathname = parsed.pathname || '/';
  } catch {
    return FALLBACK_CATEGORY;
  }

  // Pass 1: Direct domain / host+path match (most accurate)
  for (const category of CATEGORIES) {
    if (category.domains.some((rule) => matchesDomainRule(hostname, pathname, rule))) {
      return category;
    }
  }

  // Catch local dev hosts like *.local or *.localhost
  if (hostname.endsWith('.local') || hostname.endsWith('.localhost')) {
    return CATEGORIES.find((c) => c.id === 'dev-cloud') || FALLBACK_CATEGORY;
  }

  // Pass 2: Lightweight title keyword fallback (word-boundary matched)
  if (title) {
    for (const category of CATEGORIES) {
      if (category.keywords?.some((kw) => matchesKeyword(title, kw))) {
        return category;
      }
    }
  }

  return FALLBACK_CATEGORY;
}
