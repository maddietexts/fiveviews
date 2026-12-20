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
  revealedCredits: [],
  revealWatch: null,
  revealWatchLate: null,
  wakeTimer: null,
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

function setWake(visible) {
  $("wakeBanner").hidden = !visible;
}

async function checkBackend() {
  state.wakeTimer = setTimeout(() => setWake(true), 1200);
  try {
    const response = await fetch(backendUrl("/api/health"), { cache: "no-store" });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error("Backend is not ready");
    setWake(false);
  } catch {
    setWake(true);
    setTimeout(checkBackend, 4000);
  } finally {
    clearTimeout(state.wakeTimer);
  }
}

function connect() {
  const ws = new WebSocket(socketUrl());
  state.ws = ws;
  ws.addEventListener("open", () => {
    state.connected = true;
    setWake(false);
    send({ type: "hello", playerId: state.playerId, countryCode: state.countryCode });
    if (state.screen === "play") send({ type: "sync" });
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
      setWake(true);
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
    if (left <= 0) {
      stopTimer();
      onRoundTimeUp();
    }
  };
  tick();
  state.timerId = setInterval(tick, 200);
}

function stopTimer() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = null;
}

function clearRevealWatch() {
  if (state.revealWatch) clearTimeout(state.revealWatch);
  if (state.revealWatchLate) clearTimeout(state.revealWatchLate);
  state.revealWatch = null;
  state.revealWatchLate = null;
}

function onRoundTimeUp() {
  if (state.screen !== "play") return;
  state.locked = true;
  $("guessSearch").disabled = true;
  $("lockedNote").hidden = false;
  $("lockedNote").textContent = "Round ending…";
  clearRevealWatch();
  state.revealWatch = setTimeout(() => {
    if (state.screen === "play") send({ type: "sync" });
  }, 2500);
  state.revealWatchLate = setTimeout(() => {
    if (state.screen !== "play") return;
    toast("Still waiting for the result. Reconnecting…");
    if (state.ws) state.ws.close();
  }, 6500);
}

function rememberCredit(credit, round) {
  if (!credit) return;
  state.revealedCredits.push({ ...credit, round });
}

function prefetchPhoto(url) {
  if (!url) return;
  const image = new Image();
  image.src = backendUrl(url);
}

function shareText() {
  const result = state.result;
  if (!result) return "";
  const you = `${flag(result.yourCountry.countryCode)} ${result.yourCountry.countryName}`;
  if (result.daily || !result.opponent) {
    return `I scored ${result.yourScore} of ${result.rounds} on today’s FiveViews challenge. I played for ${you}. ${location.origin}`;
  }
  const them = `${flag(result.opponent.countryCode)} a stranger playing for ${result.opponent.countryName}`;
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
    $("queueTitle").textContent = message.rematch ? "Waiting for a rematch" : "Looking for a stranger";
    $("queueText").textContent = message.rematch
      ? "Hang tight. If the rematch does not start, we’ll find another stranger."
      : "Hang tight. We’re finding you a stranger to play against.";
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
    $("matchEyebrow").textContent = "Match found";
    $("youFlag").textContent = flag(message.you.countryCode);
    $("youName").textContent = message.you.countryName;
    if (message.daily || !message.opponent) {
      $("oppFlag").textContent = "📅";
      $("oppName").textContent = "Today";
      $("oppLabel").textContent = "Challenge";
    } else {
      $("oppFlag").textContent = flag(message.opponent.countryCode);
      $("oppName").textContent = message.opponent.countryName;
      $("oppLabel").textContent = "Stranger";
    }
    $("matchNote").textContent = message.daily
      ? `Today’s challenge, ${message.dailyDate}. Same five photos for everyone.`
      : "Same five photos. Guess the country.";
    show("match");
    return;
  }
  if (message.type === "round") {
    clearRevealWatch();
    state.round = message;
    state.locked = false;
    state.opponentGuessed = false;
    $("roundLabel").textContent = `Photo ${message.round} of ${message.total}`;
    $("youScoreLine").textContent = `You ${currentScore("you")}`;
    $("oppScoreLine").textContent = message.daily ? "Today’s challenge" : `Them ${currentScore("opp")}`;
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
    clearRevealWatch();
    state.lastReveal = message;
    rememberCredit(message.credit, message.round);
    prefetchPhoto(message.nextPhotoUrl);
    $("revealRound").textContent = `Photo ${message.round} of ${message.total}`;
    $("revealCountry").textContent = `${flag(message.correctCode)} ${message.correctName}`;
    $("youReveal").className = "reveal-card " + (message.yourCorrect ? "good" : "bad");
    $("youRevealText").textContent = message.yourCorrect
      ? "You got it"
      : message.yourTimedOut
        ? "Time ran out"
        : `You guessed ${message.yourGuessName || "nothing"}`;
    $("oppRevealLabel").textContent = message.daily ? "Challenge" : "Opponent";
    $("oppReveal").className = "reveal-card " + (message.daily ? "" : message.opponentCorrect ? "good" : "bad");
    $("oppRevealText").textContent = message.daily
      ? "Same photos for everyone today"
      : message.opponentLeft
        ? "Opponent left"
        : message.opponentCorrect
          ? "They got it"
          : message.opponentTimedOut
            ? "They ran out of time"
            : "They missed";
    $("revealScore").textContent = message.daily
      ? `${message.yourScore}`
      : `${message.yourScore} – ${message.opponentScore}`;
    const credit = message.credit;
    $("revealCredit").textContent = credit
      ? `${credit.author} · ${credit.license}`
      : "";
    show("reveal");
    return;
  }
  if (message.type === "result") {
    state.result = message;
    state.ranking = message.ranking;
    const won = message.yourScore > message.opponentScore;
    const tied = message.yourScore === message.opponentScore;
    $("resultEyebrow").textContent = "Match over";
    $("resultTitle").textContent = message.daily
      ? `You scored ${message.yourScore}`
      : won ? "You win" : tied ? "It’s a tie" : "They win";
    $("resultLede").textContent = message.daily
      ? `You scored ${message.yourScore} of ${message.rounds} on today’s challenge.`
      : `You scored ${message.yourScore} of ${message.rounds}. The stranger scored ${message.opponentScore}.`;
    $("resultRankLine").textContent = standingText(message.standing);
    $("shareScore").textContent = message.daily
      ? `${message.yourScore}/${message.rounds}`
      : `${message.yourScore}–${message.opponentScore}`;
    $("shareLine").textContent = `${flag(message.yourCountry.countryCode)} Played for ${message.yourCountry.countryName}`;
    $("shareFoot").textContent = message.daily
      ? "Today’s challenge · FiveViews"
      : "Five photos. Guess the country. · FiveViews";
    const breakdown = $("resultBreakdown");
    breakdown.innerHTML = "";
    (message.breakdown || []).forEach((row) => {
      const item = document.createElement("li");
      const guess = row.yourGuess ? countryName(row.yourGuess) : "No guess";
      item.innerHTML = `
        <span>${row.round}</span>
        <span>${escapeHtml(row.correctName)}<br /><small>You guessed ${escapeHtml(guess)}</small></span>
        <span class="mark ${row.yourCorrect ? "good" : "bad"}">${row.yourCorrect ? "You" : "Miss"}${message.daily ? "" : row.opponentCorrect ? " · They hit" : " · They missed"}</span>
      `;
      breakdown.appendChild(item);
    });
    $("copyStatus").hidden = true;
    renderRanking($("homeRank"), state.ranking, 3);
    show("result");
  }
}

function standingText(standing) {
  if (!standing) return "";
  const pct = standing.total ? `${Math.round(standing.accuracy * 100)}%` : "0%";
  if (standing.ranked && standing.place) {
    return `${standing.name} is ${ordinal(standing.place)} on the world ranking, ${pct} accuracy, ${standing.correct}/${standing.total} correct.`;
  }
  return `${standing.name} has ${standing.correct}/${standing.total} correct and needs ${standing.minAnswers} answers to take a ranked place.`;
}

function ordinal(value) {
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
  if (value % 10 === 1) return `${value}st`;
  if (value % 10 === 2) return `${value}nd`;
  if (value % 10 === 3) return `${value}rd`;
  return `${value}th`;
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
  if (!state.revealedCredits.length) {
    list.innerHTML = `<p class="fine">${escapeHtml(data.note || "Photo credits appear after each photo is revealed.")}</p>`;
    return;
  }
  state.revealedCredits.forEach((photo) => {
    const item = document.createElement("article");
    item.className = "credit-item";
    const author = photo.author || "Unknown author";
    item.innerHTML = `<strong>Photo ${escapeHtml(photo.round)}</strong>${escapeHtml(author)}<br />${escapeHtml(photo.license)}<br /><a href="${escapeHtml(photo.source)}" target="_blank" rel="noopener noreferrer">Source</a>`;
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
function startPlay(mode) {
  if (!state.countryCode) {
    $("countrySearch").value = "";
    renderCountryList($("countryList"), "", setCountry, state.countryCode);
    show("country");
    return;
  }
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
    toast("Still connecting. Try again in a moment.");
    setWake(true);
    return;
  }
  send(mode === "daily" ? { type: "play", mode: "daily" } : { type: "play" });
}
$("playBtn").addEventListener("click", () => startPlay());
$("dailyBtn").addEventListener("click", () => startPlay("daily"));
$("cancelBtn").addEventListener("click", () => send({ type: "cancel" }));
$("countrySearch").addEventListener("input", (event) => {
  renderCountryList($("countryList"), event.target.value, setCountry, state.countryCode);
});
$("guessSearch").addEventListener("input", (event) => {
  renderCountryList($("guessList"), event.target.value, submitGuess, null);
});
$("againBtn").addEventListener("click", () => send({ type: "play" }));
$("rematchBtn").addEventListener("click", () => send({ type: "rematch" }));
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
checkBackend();
connect();
if (!state.countryCode) {
  show("country");
}
