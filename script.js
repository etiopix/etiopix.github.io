const PLACEHOLDER = "placeholder.webp";
const PRELOAD_SECONDS = 30;
const HISTORY_LIMIT = 20;

const $ = (id) => document.getElementById(id);
const audio = $("audio");
const mute = $("mute");
const volume = $("volume");
const hint = $("hint");
const cover = $("cover");
const historyDialog = $("history");
const historyList = $("history-list");
const icon = document.head.appendChild(document.createElement("link"));
icon.rel = "icon";
cover.addEventListener("load", () => {
    icon.href = cover.src;
    if (cover.src.endsWith(PLACEHOLDER)) {
        $("backdrops").replaceChildren();
    } else {
        setBackground(cover.src);
    }
});

function setBackground(url) {
    const layer = document.createElement("div");
    layer.className = "backdrop";
    layer.style.backgroundImage = `url("${url}")`;
    layer.addEventListener("animationend", () => {
        while (layer.previousElementSibling) {
            layer.previousElementSibling.remove();
        }
    });
    $("backdrops").append(layer);
}

const songs = (window.PLAYLIST || []).filter((song) => song.duration > 0);
const cycleLength = songs.reduce((sum, song) => sum + song.duration, 0);
let current = null;
let upcoming = null;
let preloader = null;
let retry = null;
let waiting = false;
let startedAt = 0;
let clock = null;

function random(seed) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffle(list, seed) {
    const result = [...list];
    const next = random(seed);
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

function now() {
    return Date.now() / 1000;
}

function locate(time) {
    const cycle = Math.floor(time / cycleLength);
    const order = shuffle(songs, cycle);
    let offset = time - cycle * cycleLength;
    let index = 0;
    while (index < order.length - 1 && offset >= order[index].duration) {
        offset -= order[index].duration;
        index++;
    }
    const next = order[index + 1] || shuffle(songs, cycle + 1)[0];
    return { song: order[index], offset, next };
}

function format(seconds) {
    if (!Number.isFinite(seconds)) {
        return "0:00";
    }
    const rest = String(Math.floor(seconds % 60)).padStart(2, "0");
    return `${Math.floor(seconds / 60)}:${rest}`;
}

function length() {
    return Number.isFinite(audio.duration) ? audio.duration : current?.duration || 0;
}

function live() {
    return Math.max(0, now() - startedAt);
}

function position() {
    return waiting ? live() : audio.currentTime;
}

function resync() {
    const time = Math.min(live(), audio.duration || live());
    if (Math.abs(audio.currentTime - time) > 3) {
        audio.currentTime = time;
    }
}

function renderTime() {
    const total = length();
    const time = Math.min(position(), total || Infinity);
    $("current").textContent = format(time);
    $("duration").textContent = format(total);
    $("progress").style.transform = `scaleX(${total ? time / total : 0})`;
}

function setArtist(text) {
    for (const item of document.querySelectorAll(".marquee span")) {
        item.textContent = text;
    }
}

function renderSong() {
    $("title").textContent = current.title || "Unknown title";
    setArtist([current.artist || "Unknown artist", current.album].filter(Boolean).join(" · "));
    cover.src = current.cover || PLACEHOLDER;
    cover.alt = current.album ? `Cover of ${current.album}` : "Cover art";
    document.title = `${$("title").textContent} · Éthiopiques Radio`;
}

function historyItem(song, start) {
    const item = document.createElement("li");
    const image = new Image(44, 44);
    image.alt = "";
    image.loading = "lazy";
    image.addEventListener("error", () => (image.src = PLACEHOLDER), { once: true });
    image.src = song.cover || PLACEHOLDER;

    const details = document.createElement("div");
    for (const text of [song.title || "Unknown title", song.artist || "Unknown artist"]) {
        const line = document.createElement("p");
        line.textContent = text;
        details.append(line);
    }

    const time = document.createElement("time");
    time.textContent = new Date(start * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    item.append(image, details, time);
    return item;
}

function renderHistory() {
    if (!current) {
        return;
    }
    let start = live() < current.duration ? startedAt : now() - locate(now()).offset;
    const items = [];
    for (let i = 0; i < HISTORY_LIMIT; i++) {
        const time = start - 0.01;
        const { song, offset } = locate(time);
        start = time - offset;
        items.push(historyItem(song, start));
    }
    historyList.replaceChildren(...items);
}

function release() {
    if (!preloader) {
        return;
    }
    preloader.removeAttribute("src");
    preloader.load();
    preloader = null;
}

function preloadNext() {
    if (preloader || !upcoming || upcoming === current) {
        return;
    }
    preloader = new Audio();
    preloader.preload = "auto";
    preloader.src = upcoming.src;
    if (upcoming.cover) {
        new Image().src = upcoming.cover;
    }
}

function tune() {
    clearTimeout(retry);
    const time = now();
    let { song, offset, next } = locate(time);
    if (song === current && song.duration - offset < 2) {
        const slot = locate(time + song.duration - offset + 0.01);
        song = slot.song;
        next = slot.next;
        offset = -(current.duration - offset);
    }
    current = song;
    upcoming = next;
    startedAt = time - offset;
    release();
    audio.src = current.src;
    renderSong();
    renderTime();
    if (historyDialog.open) {
        renderHistory();
    }
    start();
}

async function start() {
    try {
        await audio.play();
    } catch (error) {
        if (error.name === "NotAllowedError") {
            wait();
        }
    }
}

function setMuted(value) {
    mute.checked = value;
    audio.muted = value;
}

function tick() {
    renderTime();
    if (live() >= current.duration) {
        tune();
    }
}

function wait() {
    if (waiting) {
        return;
    }
    waiting = true;
    setMuted(true);
    hint.hidden = false;
    clock = setInterval(tick, 250);
}

async function join() {
    if (!waiting) {
        return;
    }
    audio.muted = false;
    try {
        await audio.play();
    } catch {
        audio.muted = true;
        return;
    }
    waiting = false;
    clearInterval(clock);
    resync();
    hint.hidden = true;
    setMuted(false);
}

$("history-open").addEventListener("click", () => {
    renderHistory();
    historyDialog.showModal();
});

historyDialog.addEventListener("click", (event) => {
    if (event.target === historyDialog) {
        historyDialog.close();
    }
});

cover.addEventListener("error", () => {
    if (!cover.src.endsWith(PLACEHOLDER)) {
        cover.src = PLACEHOLDER;
    }
});

mute.addEventListener("change", () => {
    audio.muted = mute.checked;
    if (!mute.checked) {
        join();
    }
});

volume.addEventListener("input", () => {
    audio.volume = volume.value / 100;
    if (waiting) {
        join();
    } else {
        setMuted(audio.volume === 0);
    }
});

for (const type of ["click", "keydown"]) {
    document.addEventListener(type, (event) => {
        if (!event.target.closest(".volume")) {
            join();
        }
    });
}

audio.addEventListener("timeupdate", () => {
    renderTime();
    if (length() && length() - audio.currentTime < PRELOAD_SECONDS) {
        preloadNext();
    }
});

audio.addEventListener("loadedmetadata", () => {
    resync();
    renderTime();
});
audio.addEventListener("play", () => {
    if (waiting || audio.readyState === 0) {
        return;
    }
    if (live() >= current.duration) {
        tune();
    } else {
        resync();
    }
});
audio.addEventListener("ended", tune);

if ("mediaSession" in navigator) {
    for (const action of ["seekbackward", "seekforward", "seekto"]) {
        navigator.mediaSession.setActionHandler(action, () => {});
    }
}
audio.addEventListener("error", () => {
    setArtist("Song unavailable");
    clearTimeout(retry);
    retry = setTimeout(tune, Math.max(5, current.duration - live()) * 1000);
});

audio.volume = volume.value / 100;
audio.muted = mute.checked;

if (songs.length) {
    tune();
} else {
    setArtist("Add songs");
}
