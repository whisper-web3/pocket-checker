/*
 * Pocket Checker — app wiring + CoinGecko data layer.
 * Live data: free public CoinGecko API, no key.
 *   GET /coins/markets?vs_currency=usd&ids=...&price_change_percentage=24h,7d,30d
 *   GET /search?query=...
 * If live data can't be reached (offline, rate limit), the app falls back to
 * the clearly-labelled cached snapshot in sample-data.js and says so on screen.
 * Numbers are never invented: a missing field becomes CAN'T VERIFY.
 */
(function () {
  "use strict";
  var V = window.PocketVerdict;
  var SOL = window.SolanaOnchain;
  var onchainCache = {}; // coinId -> Promise<onchain supply result>
  var API = "https://api.coingecko.com/api/v3";

  var FEATURED = [
    { id: "solana", symbol: "SOL", name: "Solana" },
    { id: "jupiter-exchange-solana", symbol: "JUP", name: "Jupiter" },
    { id: "bonk", symbol: "BONK", name: "Bonk" },
    { id: "pyth-network", symbol: "PYTH", name: "Pyth Network" }
  ];

  // One-tap example claims. Each names its coin; all are checked LIVE.
  var EXAMPLES = [
    { coinId: "solana", text: "SOL is up 10% today!" },
    { coinId: "jupiter-exchange-solana", text: "JUP is a top 10 coin!" },
    { coinId: "bonk", text: "BONK does over $100 million in volume a day!" },
    { coinId: "pyth-network", text: "PYTH is worth over $1 billion!" },
    { coinId: "solana", text: "SOL did a 2x this month!" },
    { coinId: "bonk", text: "BONK has huge volume right now!" }
  ];

  var state = {
    selected: FEATURED[0],
    cache: {},        // id -> { coin, at }
    usingSample: false,
    lastCheckedAt: null
  };

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    chips: $("coin-chips"), search: $("coin-search"), results: $("search-results"),
    selected: $("selected-coin"), claim: $("claim-input"), examples: $("examples"),
    check: $("check-btn"), status: $("status"),
    card: $("verdict-card"), word: $("verdict-word"), sentence: $("verdict-sentence"),
    facts: $("verdict-facts"), source: $("verdict-source"),
    banner: $("sample-banner"), sampleWhen: $("sample-when")
  };

  // ---------- data normalisation ----------

  function normalise(raw) {
    if (!raw) return null;
    return {
      id: raw.id,
      name: raw.name,
      symbol: (raw.symbol || "").toUpperCase(),
      current_price: num(raw.current_price),
      market_cap: num(raw.market_cap),
      market_cap_rank: raw.market_cap_rank != null ? raw.market_cap_rank : null,
      total_volume: num(raw.total_volume),
      ath: num(raw.ath),
      chg: {
        "24h": num(raw.price_change_percentage_24h),
        "7d": num(raw.price_change_percentage_7d_in_currency),
        "30d": num(raw.price_change_percentage_30d_in_currency)
      },
      lastUpdated: raw.last_updated || null
    };
  }
  function num(x) { return (x === null || x === undefined || isNaN(x)) ? null : Number(x); }

  // ---------- fetching (with polite rate-limit handling) ----------

  function fetchJson(url, attempt) {
    attempt = attempt || 0;
    return fetch(url, { headers: { "accept": "application/json" } }).then(function (res) {
      if (res.status === 429 && attempt < 2) {
        // CoinGecko free tier asks us to slow down — wait and retry, honestly.
        return new Promise(function (resolve) { setTimeout(resolve, 2500 * (attempt + 1)); })
          .then(function () { return fetchJson(url, attempt + 1); });
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  function sampleCoin(id) {
    if (!window.POCKET_SAMPLE) return null;
    var raw = null;
    window.POCKET_SAMPLE.coins.forEach(function (c) { if (c.id === id) raw = c; });
    return raw ? normalise(raw) : null;
  }

  function getMarket(id) {
    var hit = state.cache[id];
    if (hit && Date.now() - hit.at < 60000) return Promise.resolve(hit.coin);
    var url = API + "/coins/markets?vs_currency=usd&ids=" + encodeURIComponent(id) +
              "&price_change_percentage=24h,7d,30d";
    return fetchJson(url).then(function (rows) {
      var coin = rows && rows[0] ? normalise(rows[0]) : null;
      if (!coin) throw new Error("empty response");
      coin.fromSample = false;
      state.cache[id] = { coin: coin, at: Date.now() };
      return coin;
    }).catch(function (err) {
      // Honest fallback: labelled snapshot, never silent.
      var snap = sampleCoin(id);
      if (snap) {
        snap.fromSample = true;
        setSampleMode(true);
        return snap;
      }
      throw err;
    });
  }

  function setSampleMode(on) {
    state.usingSample = on;
    if (on && window.POCKET_SAMPLE) {
      els.banner.hidden = false;
      els.sampleWhen.textContent = new Date(window.POCKET_SAMPLE.capturedAt).toLocaleString();
    }
  }

  function searchCoins(query) {
    var url = API + "/search?query=" + encodeURIComponent(query);
    return fetchJson(url).then(function (data) {
      return (data.coins || []).slice(0, 6).map(function (c) {
        return { id: c.id, symbol: (c.symbol || "").toUpperCase(), name: c.name };
      });
    });
  }

  // ---------- UI ----------

  function renderChips() {
    els.chips.innerHTML = "";
    FEATURED.forEach(function (c) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = c.symbol;
      b.setAttribute("aria-pressed", state.selected && state.selected.id === c.id ? "true" : "false");
      b.addEventListener("click", function () { selectCoin(c); });
      els.chips.appendChild(b);
    });
  }

  function selectCoin(c) {
    state.selected = c;
    els.selected.hidden = false;
    els.selected.textContent = "Checking claims about: " + c.name + " (" + c.symbol + ")";
    els.results.innerHTML = "";
    renderChips();
  }

  function renderExamples() {
    els.examples.innerHTML = "";
    EXAMPLES.forEach(function (ex) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = "\u201C" + ex.text + "\u201D";
      b.addEventListener("click", function () {
        var coin = FEATURED.filter(function (f) { return f.id === ex.coinId; })[0];
        if (coin) selectCoin(coin);
        els.claim.value = ex.text;
        runCheck();
      });
      els.examples.appendChild(b);
    });
  }

  var searchTimer = null;
  els.search.addEventListener("input", function () {
    var q = els.search.value.trim();
    clearTimeout(searchTimer);
    if (q.length < 2) { els.results.innerHTML = ""; return; }
    searchTimer = setTimeout(function () {
      searchCoins(q).then(function (coins) {
        els.results.innerHTML = "";
        if (!coins.length) {
          els.results.innerHTML = "<p class='status'>No coin found with that name. Check the spelling.</p>";
          return;
        }
        coins.forEach(function (c) {
          var b = document.createElement("button");
          b.type = "button";
          b.textContent = c.name + " (" + c.symbol + ")";
          b.addEventListener("click", function () { selectCoin(c); els.search.value = ""; });
          els.results.appendChild(b);
        });
      }).catch(function () {
        els.results.innerHTML = "<p class='status'>Search couldn't reach the data service. The four big buttons above still work.</p>";
      });
    }, 450);
  });

  function factRow(label, value) {
    if (value === null || value === undefined) return "";
    return "<dt>" + label + "</dt><dd>" + value + "</dd>";
  }

  function showVerdict(result, coin) {
    var map = { "true": ["TRUE", "v-true"], "not-true": ["NOT TRUE", "v-false"], "cant-verify": ["CAN'T VERIFY", "v-unknown"] };
    var m = map[result.verdict] || map["cant-verify"];
    els.card.hidden = false;
    els.card.className = "verdict-card " + m[1];
    els.word.textContent = m[0];
    els.sentence.textContent = result.sentence;
    els.facts.innerHTML =
      factRow("Price now", V.fmtPrice(coin.current_price)) +
      factRow("Change today", V.fmtPct(coin.chg["24h"])) +
      factRow("Size rank", coin.market_cap_rank != null ? "#" + coin.market_cap_rank + " of all coins" : null) +
      factRow("Traded today", V.fmtMoney(coin.total_volume)) +
      "<dt>Supply on Solana</dt><dd class=\"onchain-value\">Checking Solana…</dd>";
    var when = coin.fromSample
      ? "Saved snapshot from " + new Date(window.POCKET_SAMPLE.capturedAt).toLocaleString() + " — live data was unreachable."
      : "Checked just now against live CoinGecko data.";
    els.source.textContent = when + " Source: CoinGecko public API.";
    attachOnchain(coin);
    els.card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /* Solana onchain supply on the verdict card. It never changes the
   * verdict: if Solana can't be reached, the card says so plainly. */
  function attachOnchain(coin) {
    var cell = els.facts.querySelector(".onchain-value");
    if (!cell || !SOL) return;
    var hit = onchainCache[coin.id];
    if (!hit || Date.now() - hit.at > 60000) {
      hit = onchainCache[coin.id] = { promise: SOL.fetchSupply(coin.id), at: Date.now() };
    }
    hit.promise.then(function (result) {
      if (!cell.isConnected) return;
      if (result.ok) {
        cell.textContent = result.supplyFormatted + " " + result.symbol +
          (result.native ? " circulating" : "");
        els.source.textContent += " Onchain figure read live from Solana mainnet RPC (" +
          result.method + ", slot " + result.slot + ").";
      } else if (result.unsupported) {
        cell.textContent = "Only checked for SOL, JUP, BONK, PYTH";
      } else {
        cell.textContent = "Couldn't check Solana just now";
        els.source.textContent += " " + SOL.summaryLine(result);
      }
    });
  }

  function runCheck() {
    var text = els.claim.value.trim();
    if (!state.selected) { els.status.textContent = "Pick a coin first."; return; }
    if (!text) { els.status.textContent = "Type or tap a claim first."; return; }
    els.check.disabled = true;
    els.status.textContent = "Checking the real numbers…";
    getMarket(state.selected.id).then(function (coin) {
      var parsed = V.parseClaim(text);
      var result = V.evaluateClaim(parsed, coin);
      state.lastCheckedAt = new Date();
      els.status.textContent = "";
      showVerdict(result, coin);
    }).catch(function () {
      els.card.hidden = false;
      els.card.className = "verdict-card v-unknown";
      els.word.textContent = "CAN'T VERIFY";
      els.sentence.textContent = "The data service can't be reached right now and there's no saved snapshot for this coin, so this claim can't be checked. That's a “don't believe it yet”, not a yes.";
      els.facts.innerHTML = "";
      els.source.textContent = "Source attempted: CoinGecko public API.";
      els.status.textContent = "";
    }).then(function () { els.check.disabled = false; });
  }

  els.check.addEventListener("click", runCheck);

  renderChips();
  renderExamples();
  selectCoin(FEATURED[0]);
})();
