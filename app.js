const COUNTRIES = window.FIVEVIEWS_COUNTRIES;
const flag = window.fiveviewsFlag;
const countryName = window.fiveviewsCountryName;

const state = {
  playerId: localStorage.getItem("fiveviews.playerId") || crypto.randomUUID(),
  countryCode: localStorage.getItem("fiveviews.country") || "",
  screen: "home",
  previousScreen: "home",
  ws: null,
  connected: false,
  ranking: null,
  match: null,
  round: null,
  locked: false,
  timerId: null,
  result: null,
  opponentGuessed: false,
};

localStorage.setItem("fiveviews.playerId", state.playerId);

const $ = (id) => document.getElementById(id);

function show(screen) {
  state.screen = screen;
  document.querySelectorAll(".screen").forEach((node) => {
    node.classList.toggle("is-active", node.dataset.screen === screen);
  });
  window.scrollTo(0, 0);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function toast(message) {
  const existing = document.querySelector(".toast");
  if (existing) existing.remove();
  const node = document.createElement("div");
  node.className = "toast";
  node.textContent = message;
  document.body.appendChild(node);
  setTimeout(() => node.remove(), 2400);
}

function backendBase() {
  return String(window.FIVEVIEWS_BACKEND || "").replace(/\/$/, "");
}

function backendUrl(path) {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const base = backendBase();
  return base ? `${base}${path}` : path;
}

function socketUrl() {
  const base = backendBase();
  if (!base) {
    const protocol = location.protocol === "https:" ? "wss" : "ws";
    return `${protocol}://${location.host}/ws`;
  }
  const url = new URL(base);
  const protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${url.host}/ws`;
}

function connect() {
  const ws = new WebSocket(socketUrl());
  state.ws = ws;
  ws.addEventListener("open", () => {
    state.connected = true;
    send({ type: "hello", playerId: state.playerId, countryCode: state.countryCode });
  });
  ws.addEventListener("message", (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    onMessage(message);
  });
  ws.addEventListener("close", () => {
    if (state.ws === ws) {
      state.connected = false;
      toast("Reconnecting…");
      setTimeout(connect, 900);
    }
  });
}

function send(payload) {
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(payload));
  }
}

function renderHomeCountry() {
  if (!state.countryCode) {
    $("homeFlag").textContent = "🏳️";
    $("homeCountryName").textContent = "Choose a country";
    return;
  }
  $("homeFlag").textContent = flag(state.countryCode);
  $("homeCountryName").textContent = countryName(state.countryCode);
}

function renderCountryList(target, query, onPick, selected) {
  const needle = query.trim().toLowerCase();
  const rows = COUNTRIES.filter(([, name]) => name.toLowerCase().includes(needle));
  target.innerHTML = "";
  rows.forEach(([code, name]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "country-option";
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", selected === code ? "true" : "false");
    button.innerHTML = `<span>${flag(code)}</span><span>${name}</span>`;
    button.addEventListener("click", () => onPick(code));
    target.appendChild(button);
  });
}

function renderRanking(target, ranking, limit) {
  const data = ranking || state.ranking;
  target.innerHTML = "";
  if (!data || !data.rows.length) {
    target.innerHTML = `<p class="fine">No ranked answers yet. Play a live match to put a country on the board.</p>`;
    return;
  }
  const rows = limit ? data.rows.slice(0, limit) : data.rows;
  rows.forEach((row, index) => {
    const item = document.createElement(limit ? "div" : "li");
    item.className = "rank-row" + (row.code === state.countryCode ? " you" : "");
    const place = row.ranked ? String(index + 1) : "–";
    const pct = row.total ? `${Math.round(row.accuracy * 100)}%` : "—";
    item.innerHTML = `
      <span>${place}</span>
      <span>${flag(row.code)}</span>
      <span>${row.name}<br /><small>${row.correct}/${row.total} correct${row.ranked ? "" : " · warming up"}</small></span>
      <span class="pct">${pct}</span>
    `;
    target.appendChild(item);
  });
}

function setCountry(code) {
  state.countryCode = code;
  localStorage.setItem("fiveviews.country", code);
  send({ type: "setCountry", countryCode: code });
  renderHomeCountry();
  show("home");
}

function startTimer(endsAt) {
  stopTimer();
  const tick = () => {
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    $("timer").textContent = String(left);
    $("timer").classList.toggle("hot", left <= 5);
    if (left <= 0) stopTimer();
  };
  tick();
  state.timerId = setInterval(tick, 200);
}

function stopTimer() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = null;
}

function shareText() {
  const result = state.result;
  if (!result) return "";
  const you = `${flag(result.yourCountry.countryCode)} ${result.yourCountry.countryName}`;
  const them = result.practice
    ? "a practice opponent"
    : `${flag(result.opponent.countryCode)} a stranger playing for ${result.opponent.countryName}`;
  const outcome =
    result.yourScore > result.opponentScore
      ? "I won"
      : result.yourScore < result.opponentScore
        ? "I lost"
        : "We tied";
  return `${outcome} ${result.yourScore}–${result.opponentScore} on FiveViews. I played for ${you} against ${them}. Five photos, guess the country. ${location.origin}`;
}

function onMessage(message) {
  if (message.type === "welcome") {
    state.ranking = message.ranking;
    renderRanking($("homeRank"), state.ranking, 3);
    if (state.countryCode) send({ type: "setCountry", countryCode: state.countryCode });
    return;
  }
  if (message.type === "ranking") {
    state.ranking = message.ranking;
    renderRanking($("homeRank"), state.ranking, 3);
    if (state.screen === "rank") renderRanking($("rankList"), state.ranking);
    return;
  }
  if (message.type === "error") {
    toast(message.message || "Something went wrong.");
    return;
  }
  if (message.type === "queued") {
    $("queueTitle").textContent = "Looking for a stranger";
    $("queueText").textContent = "Hang tight. If nobody joins soon, you’ll get a practice opponent so you can still play.";
    show("queue");
    return;
  }
  if (message.type === "cancelled") {
    show("home");
    return;
  }
  if (message.type === "match") {
    state.match = message;
    state.result = null;
    $("matchEyebrow").textContent = message.practice ? "Practice match" : "Match found";
    $("youFlag").textContent = flag(message.you.countryCode);
    $("youName").textContent = message.you.countryName;
    $("oppFlag").textContent = flag(message.opponent.countryCode);
    $("oppName").textContent = message.opponent.countryName;
    $("oppLabel").textContent = message.practice ? "Practice opponent" : "Stranger";
    $("matchNote").textContent = message.practice
      ? "No stranger was free, so this is a practice opponent. Practice scores do not change the world ranking."
      : "Same five photos. Guess the country.";
    show("match");
    return;
  }
  if (message.type === "round") {
    state.round = message;
    state.locked = false;
    state.opponentGuessed = false;
    $("roundLabel").textContent = `Photo ${message.round} of ${message.total}`;
    $("youScoreLine").textContent = `You ${currentScore("you")}`;
    $("oppScoreLine").textContent = `Them ${currentScore("opp")}`;
    $("photo").src = backendUrl(message.photoUrl);
    $("photo").alt = "Mystery place. Guess the country.";
    $("playPrompt").hidden = false;
    $("lockedNote").hidden = true;
    $("guessSearch").value = "";
    $("guessSearch").disabled = false;
    renderCountryList($("guessList"), "", submitGuess, null);
    startTimer(message.endsAt);
    show("play");
    return;
  }
  if (message.type === "guessLocked") {
    state.locked = true;
    $("guessSearch").disabled = true;
    $("lockedNote").hidden = false;
    $("lockedNote").textContent = state.opponentGuessed
      ? "Both guesses are in."
      : "Guess locked. Waiting for the other player.";
    return;
  }
  if (message.type === "opponentGuessed") {
    state.opponentGuessed = true;
    if (state.locked) $("lockedNote").textContent = "The other player has guessed.";
    return;
  }
  if (message.type === "opponentLeft") {
    toast("The other player left. Their remaining answers count as misses.");
    return;
  }
  if (message.type === "reveal") {
    stopTimer();
    state.lastReveal = message;
    $("revealRound").textContent = `Photo ${message.round} of ${message.total}`;
    $("revealCountry").textContent = `${flag(message.correctCode)} ${message.correctName}`;
    $("youReveal").className = "reveal-card " + (message.yourCorrect ? "good" : "bad");
    $("youRevealText").textContent = message.yourCorrect
      ? "You got it"
      : message.yourTimedOut
        ? "Time ran out"
        : `You guessed ${message.yourGuessName || "nothing"}`;
    $("oppRevealLabel").textContent = message.practice ? "Practice opponent" : "Opponent";
    $("oppReveal").className = "reveal-card " + (message.opponentCorrect ? "good" : "bad");
    $("oppRevealText").textContent = message.opponentLeft
      ? "Opponent left"
      : message.opponentCorrect
        ? "They got it"
        : message.opponentTimedOut
          ? "They ran out of time"
          : "They missed";
    $("revealScore").textContent = `${message.yourScore} – ${message.opponentScore}`;
    show("reveal");
    return;
  }
  if (message.type === "result") {
    state.result = message;
    state.ranking = message.ranking;
    const won = message.yourScore > message.opponentScore;
    const tied = message.yourScore === message.opponentScore;
    $("resultEyebrow").textContent = message.practice ? "Practice match over" : "Match over";
    $("resultTitle").textContent = won ? "You win" : tied ? "It’s a tie" : "They win";
    $("resultLede").textContent = message.practice
      ? `You scored ${message.yourScore} of ${message.rounds}. Practice opponent scored ${message.opponentScore}. This match did not change the world ranking.`
      : `You scored ${message.yourScore} of ${message.rounds}. The stranger scored ${message.opponentScore}. Your correct guesses count for ${message.yourCountry.countryName}.`;
    $("shareScore").textContent = `${message.yourScore}–${message.opponentScore}`;
    $("shareLine").textContent = `${flag(message.yourCountry.countryCode)} Played for ${message.yourCountry.countryName}`;
    $("shareFoot").textContent = message.practice
      ? "Practice match · FiveViews"
      : "Five photos. Guess the country. · FiveViews";
    const breakdown = $("resultBreakdown");
    breakdown.innerHTML = "";
    (message.breakdown || []).forEach((row) => {
      const item = document.createElement("li");
      const guess = row.yourGuess ? countryName(row.yourGuess) : "No guess";
      item.innerHTML = `
        <span>${row.round}</span>
        <span>${escapeHtml(row.correctName)}<br /><small>You guessed ${escapeHtml(guess)}</small></span>
        <span class="mark ${row.yourCorrect ? "good" : "bad"}">${row.yourCorrect ? "You" : "Miss"} · ${row.opponentCorrect ? "They hit" : "They missed"}</span>
      `;
      breakdown.appendChild(item);
    });
    $("copyStatus").hidden = true;
    renderRanking($("homeRank"), state.ranking, 3);
    show("result");
  }
}

function currentScore(side) {
  const reveal = state.lastReveal;
  if (!reveal) return 0;
  return side === "you" ? reveal.yourScore : reveal.opponentScore;
}

function submitGuess(code) {
  if (!state.round || state.locked) return;
  state.locked = true;
  send({ type: "guess", round: state.round.round, countryCode: code });
  renderCountryList($("guessList"), $("guessSearch").value, submitGuess, code);
}

async function loadCredits() {
  const response = await fetch(backendUrl("/api/credits"));
  const data = await response.json();
  const list = $("creditList");
  list.innerHTML = "";
  data.photos.forEach((photo) => {
    const item = document.createElement("article");
    item.className = "credit-item";
    const author = photo.author || "Unknown author";
    item.innerHTML = `<strong>${escapeHtml(photo.country)}</strong>${escapeHtml(author)}<br />${escapeHtml(photo.license)}<br /><a href="${escapeHtml(photo.source)}" target="_blank" rel="noopener noreferrer">Source</a>`;
    list.appendChild(item);
  });
}

$("brandBtn").addEventListener("click", () => {
  if (state.screen === "queue") send({ type: "cancel" });
  show("home");
});
$("rankBtn").addEventListener("click", () => {
  state.previousScreen = state.screen === "rank" ? "home" : state.screen;
  send({ type: "ranking" });
  renderRanking($("rankList"), state.ranking);
  show("rank");
});
$("homeCountryBtn").addEventListener("click", () => {
  $("countrySearch").value = "";
  renderCountryList($("countryList"), "", setCountry, state.countryCode);
  show("country");
});
$("playBtn").addEventListener("click", () => {
  if (!state.countryCode) {
    $("countrySearch").value = "";
    renderCountryList($("countryList"), "", setCountry, state.countryCode);
    show("country");
    return;
  }
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
    toast("Still connecting. Try again in a moment.");
    return;
  }
  send({ type: "play" });
});
$("cancelBtn").addEventListener("click", () => send({ type: "cancel" }));
$("countrySearch").addEventListener("input", (event) => {
  renderCountryList($("countryList"), event.target.value, setCountry, state.countryCode);
});
$("guessSearch").addEventListener("input", (event) => {
  renderCountryList($("guessList"), event.target.value, submitGuess, null);
});
$("againBtn").addEventListener("click", () => send({ type: "play" }));
$("resultRankBtn").addEventListener("click", () => {
  renderRanking($("rankList"), state.ranking);
  show("rank");
});
$("rankBackBtn").addEventListener("click", () => show(state.previousScreen === "result" ? "result" : "home"));
$("creditsBtn").addEventListener("click", async () => {
  await loadCredits();
  show("credits");
});
$("creditsBackBtn").addEventListener("click", () => show("rank"));
$("copyBtn").addEventListener("click", async () => {
  const text = shareText();
  try {
    await navigator.clipboard.writeText(text);
    $("copyStatus").hidden = false;
    $("copyStatus").textContent = "Result copied.";
  } catch {
    $("copyStatus").hidden = false;
    $("copyStatus").textContent = text;
  }
});
$("shareXBtn").addEventListener("click", () => {
  const url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText())}`;
  window.open(url, "_blank", "noopener,noreferrer");
});

renderHomeCountry();
renderCountryList($("countryList"), "", setCountry, state.countryCode);
connect();
if (!state.countryCode) {
  show("country");
}
