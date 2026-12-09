/*
 * Pocket Checker — verdict logic.
 * Pure functions, no network, no DOM. Used by the browser app (window.PocketVerdict)
 * and by the Node test suite (module.exports).
 *
 * Rule #1: a verdict is only ever computed from numbers that were actually
 * fetched. Missing numbers produce "cant-verify", never a guess.
 */
(function (root) {
  "use strict";

  // ---------- number formatting (plain language) ----------

  function fmtMoney(n) {
    if (n === null || n === undefined || isNaN(n)) return null;
    var abs = Math.abs(n);
    if (abs >= 1e12) return "$" + trimNum(n / 1e12) + " trillion";
    if (abs >= 1e9) return "$" + trimNum(n / 1e9) + " billion";
    if (abs >= 1e6) return "$" + trimNum(n / 1e6) + " million";
    if (abs >= 1e3) return "$" + trimNum(n / 1e3) + " thousand";
    return "$" + trimNum(n);
  }

  function fmtPrice(n) {
    if (n === null || n === undefined || isNaN(n)) return null;
    if (n >= 1) return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 0 });
    if (n >= 0.01) return "$" + n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
    // tiny prices (meme coins): show significant digits, no fake precision games
    return "$" + Number(n.toPrecision(3)).toString();
  }

  function trimNum(n) {
    var s = n.toFixed(2);
    return s.replace(/\.?0+$/, "");
  }

  function fmtPct(n) {
    if (n === null || n === undefined || isNaN(n)) return null;
    var sign = n > 0 ? "+" : "";
    return sign + trimNum(n) + "%";
  }

  // ---------- claim parsing ----------

  var MONEY_WORDS = { trillion: 1e12, billion: 1e9, million: 1e6, thousand: 1e3, b: 1e9, m: 1e6, k: 1e3, bn: 1e9 };

  function parseMoney(str) {
    // str like "1.5", with optional unit word captured separately
    var v = parseFloat(str.replace(/,/g, ""));
    return isNaN(v) ? null : v;
  }

  function periodFromText(t) {
    if (/\b(today|24h|24 hours|past day|last day|daily)\b/.test(t)) return "24h";
    if (/\b(this week|past week|last week|7 days|week|weekly)\b/.test(t)) return "7d";
    if (/\b(this month|past month|last month|30 days|month|monthly)\b/.test(t)) return "30d";
    return null;
  }

  var PERIOD_LABEL = { "24h": "today", "7d": "this week", "30d": "this month" };

  /**
   * Parse a plain-English hype claim.
   * Returns { type, ... } or { type: "unknown", reason }.
   * Token identification is NOT done here — the app resolves the token
   * separately (search box / tapped coin); the claim text may also name it,
   * which the app strips before calling this.
   */
  function parseClaim(rawText) {
    var t = " " + String(rawText || "").toLowerCase().replace(/\s+/g, " ").trim() + " ";
    if (t.trim().length < 3) return { type: "unknown", reason: "The claim is empty." };

    var m;

    // --- "up/down 10x" (multiple), optional period ---
    m = t.match(/\b(up|down|did|done|went|pumped|grew|rose|made|hit)\b[^0-9]{0,12}?(\d+(?:\.\d+)?)\s*x\b/) ||
        t.match(/\b(\d+(?:\.\d+)?)\s*x\b/);
    if (m) {
      var mult = parseFloat(m[2] || m[1]);
      var period = periodFromText(t);
      if (!period) {
        return { type: "multiple-noperiod", multiple: mult };
      }
      var dirDown = /\b(down|dropped|fell|lost|dumped|crashed)\b/.test(t);
      return { type: "multiple", multiple: mult, period: period, direction: dirDown ? "down" : "up" };
    }

    // --- "up/down N%" price change ---
    m = t.match(/\b(up|down|rose|grew|gained|pumped|climbed|fell|dropped|lost|dumped|crashed|surged|jumped|slid|dipped)\b[^0-9%]{0,16}?(\d+(?:\.\d+)?)\s*(%|percent)/);
    if (m) {
      var downWords = ["down", "fell", "dropped", "lost", "dumped", "crashed", "slid", "dipped"];
      return {
        type: "change",
        direction: downWords.indexOf(m[1]) >= 0 ? "down" : "up",
        amount: parseFloat(m[2]),
        period: periodFromText(t) || "24h",
        periodAssumed: !periodFromText(t)
      };
    }
    // "N% up/down" word order
    m = t.match(/(\d+(?:\.\d+)?)\s*(%|percent)\s*(up|down|gain|drop)?/);
    if (m && /\b(up|down|gain|drop|grew|fell)\b/.test(t)) {
      return {
        type: "change",
        direction: (m[3] === "down" || m[3] === "drop" || /\bfell\b/.test(t)) ? "down" : "up",
        amount: parseFloat(m[1]),
        period: periodFromText(t) || "24h",
        periodAssumed: !periodFromText(t)
      };
    }

    // --- "top 10 coin" (market-cap rank) ---
    m = t.match(/\btop\s*[- ]?\s*(\d+)\b/);
    if (m) return { type: "rank", topN: parseInt(m[1], 10) };

    // --- volume: "$X (a) day volume", "does $X in volume", "volume over $X" ---
    if (/\bvolume\b|\btraded\b|\btrading\b/.test(t)) {
      m = t.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(trillion|billion|million|thousand|bn|b|m|k)?\b/);
      if (m) {
        var vamt = parseMoney(m[1]) * (m[2] ? MONEY_WORDS[m[2]] : 1);
        return { type: "volume", amount: vamt, over: !/\b(under|below|less than)\b/.test(t) };
      }
      return { type: "volume-vague" };
    }

    // --- market cap / "worth $X" ---
    if (/\bmarket\s*cap\b|\bworth\b|\bvalued\b/.test(t)) {
      m = t.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(trillion|billion|million|thousand|bn|b|m|k)?\b/);
      if (m) {
        var mamt = parseMoney(m[1]) * (m[2] ? MONEY_WORDS[m[2]] : 1);
        return { type: "marketcap", amount: mamt, over: !/\b(under|below|less than)\b/.test(t) };
      }
    }

    // --- price level: "over $100", "costs $50", "is $5" ---
    m = t.match(/(?:over|above|more than|at least|under|below|less than|costs?|priced at|is|trading at|worth|to|hits?|reach(?:es)?|going to)\s*\$\s*([\d,]+(?:\.\d+)?)\s*(trillion|billion|million|thousand|bn|b|m|k)?\b/);
    if (m) {
      var pamt = parseMoney(m[1]) * (m[2] ? MONEY_WORDS[m[2]] : 1);
      var over = !/^\s*(under|below|less than)/.test(t) && !/\b(under|below|less than)\b/.test(t.slice(0, t.indexOf("$")));
      return { type: "price", amount: pamt, over: over };
    }

    return { type: "unknown", reason: "I can't turn that into something checkable yet." };
  }

  // ---------- verdict evaluation ----------

  function cantVerify(sentence) {
    return { verdict: "cant-verify", sentence: sentence };
  }

  /**
   * coin: { name, symbol, current_price, market_cap, market_cap_rank,
   *         total_volume, chg: { "24h": n, "7d": n, "30d": n } }
   * Any field may be null — that yields cant-verify for claims needing it.
   */
  function evaluateClaim(parsed, coin) {
    if (!parsed) return cantVerify("That claim couldn't be read.");
    var name = coin && coin.name ? coin.name : "This coin";

    switch (parsed.type) {
      case "unknown":
        return cantVerify(parsed.reason + " Try one of the example claims, or phrase it like \u201C" + name + " is up 10% today\u201D.");

      case "multiple-noperiod":
        return cantVerify("\u201C" + parsed.multiple + "x\u201D from when? A rise means nothing without a starting point — ask the person claiming it when it started, then check again with a time period.");

      case "multiple": {
        var chgM = coin && coin.chg ? coin.chg[parsed.period] : null;
        if (chgM === null || chgM === undefined) return cantVerify("The price history for " + name + " " + PERIOD_LABEL[parsed.period] + " isn't available right now, so this can't be checked.");
        // an Nx rise means a (N-1)*100% gain; an Nx drop (rare phrasing) means -(1-1/N)*100%
        var need = parsed.direction === "up" ? (parsed.multiple - 1) * 100 : -(1 - 1 / parsed.multiple) * 100;
        var ok = parsed.direction === "up" ? chgM >= need * 0.9 : chgM <= need * 0.9;
        var realMove = chgM >= 0
          ? "it is actually up " + trimNum(chgM) + "% " + PERIOD_LABEL[parsed.period] + " (about " + trimNum(1 + chgM / 100) + "x)"
          : "it is actually down " + trimNum(Math.abs(chgM)) + "% " + PERIOD_LABEL[parsed.period];
        return {
          verdict: ok ? "true" : "not-true",
          sentence: ok
            ? "Yes — " + realMove + ", which matches the " + parsed.multiple + "x claim."
            : "No — " + realMove + ", nowhere near a " + parsed.multiple + "x " + parsed.direction + " move " + PERIOD_LABEL[parsed.period] + "."
        };
      }

      case "change": {
        var chg = coin && coin.chg ? coin.chg[parsed.period] : null;
        if (chg === null || chg === undefined) return cantVerify("The price change for " + name + " " + PERIOD_LABEL[parsed.period] + " isn't available right now, so this can't be checked.");
        var actualDir = chg >= 0 ? "up" : "down";
        var actualMag = Math.abs(chg);
        // Claim holds if the direction is right and the real move is at least
        // 3/4 of the claimed size (people round; hype inflates).
        var holds = actualDir === parsed.direction && actualMag >= parsed.amount * 0.75;
        var periodNote = PERIOD_LABEL[parsed.period];
        var realSentence = name + " is actually " + actualDir + " " + trimNum(actualMag) + "% " + periodNote + ".";
        return {
          verdict: holds ? "true" : "not-true",
          sentence: holds
            ? "Yes — " + realSentence
            : "No — " + realSentence + " The claim said " + parsed.direction + " " + trimNum(parsed.amount) + "%."
        };
      }

      case "rank": {
        var rank = coin ? coin.market_cap_rank : null;
        if (rank === null || rank === undefined) return cantVerify("The size ranking for " + name + " isn't available right now, so this can't be checked.");
        var inTop = rank <= parsed.topN;
        return {
          verdict: inTop ? "true" : "not-true",
          sentence: inTop
            ? "Yes — " + name + " is ranked #" + rank + " of all coins by size, which is inside the top " + parsed.topN + "."
            : "No — " + name + " is ranked #" + rank + " of all coins by size, not in the top " + parsed.topN + "."
        };
      }

      case "volume": {
        var vol = coin ? coin.total_volume : null;
        if (vol === null || vol === undefined) return cantVerify("Today's trading amount for " + name + " isn't available right now, so this can't be checked.");
        var volOk = parsed.over ? vol >= parsed.amount : vol <= parsed.amount;
        return {
          verdict: volOk ? "true" : "not-true",
          sentence: (volOk ? "Yes" : "No") + " — about " + fmtMoney(vol) + " worth of " + name + " changed hands in the last 24 hours. The claim said " + (parsed.over ? "over " : "under ") + fmtMoney(parsed.amount) + "."
        };
      }

      case "volume-vague":
        return cantVerify("\u201CHuge volume\u201D is too vague to check — huge compared to what? Ask for a number, like \u201C$100 million a day\u201D, and check that instead.");

      case "marketcap": {
        var mc = coin ? coin.market_cap : null;
        if (mc === null || mc === undefined) return cantVerify("The total value of " + name + " isn't available right now, so this can't be checked.");
        var mcOk = parsed.over ? mc >= parsed.amount : mc <= parsed.amount;
        return {
          verdict: mcOk ? "true" : "not-true",
          sentence: (mcOk ? "Yes" : "No") + " — all of " + name + " together is currently worth about " + fmtMoney(mc) + ". The claim said " + (parsed.over ? "over " : "under ") + fmtMoney(parsed.amount) + "."
        };
      }

      case "price": {
        var price = coin ? coin.current_price : null;
        if (price === null || price === undefined) return cantVerify("The current price of " + name + " isn't available right now, so this can't be checked.");
        var priceOk = parsed.over ? price >= parsed.amount : price <= parsed.amount;
        return {
          verdict: priceOk ? "true" : "not-true",
          sentence: (priceOk ? "Yes" : "No") + " — one " + name + " costs " + fmtPrice(price) + " right now. The claim said " + (parsed.over ? "over " : "under ") + fmtPrice(parsed.amount) + "."
        };
      }
    }
    return cantVerify("That claim couldn't be checked.");
  }

  var api = { parseClaim: parseClaim, evaluateClaim: evaluateClaim, fmtMoney: fmtMoney, fmtPrice: fmtPrice, fmtPct: fmtPct, PERIOD_LABEL: PERIOD_LABEL };
  root.PocketVerdict = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
