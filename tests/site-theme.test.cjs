const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const loadTs = require("./helpers/load-ts.cjs");

const load = loadTs({
  "next/navigation": {
    usePathname: () => "/",
    useSearchParams: () => new URLSearchParams(),
  },
  "./christmas-music-player.module.css": {
    __esModule: true,
    default: new Proxy({}, { get: (_, key) => key }),
  },
});

const themeTypes = load("lib/theme/site-theme-types.ts");
const { SiteThemeProvider, useSiteTheme } = load("app/components/site-theme-provider.tsx");
const musicPlayerMod = load("app/components/christmas-music-player.tsx");
const ChristmasMusicPlayer = musicPlayerMod.default;
const {
  SantaHatMark,
  UtilitySnowflake,
  ChristmasCornerBranches,
  ChristmasCalculatorDecor,
} = load("app/components/christmas-accents.tsx");

test("normalizeSiteTheme supports default, christmas aliases, and safe fallback", () => {
  assert.equal(themeTypes.normalizeSiteTheme("default"), "default");
  assert.equal(themeTypes.normalizeSiteTheme("STANDARD"), "default");
  assert.equal(themeTypes.normalizeSiteTheme("christmas"), "christmas");
  assert.equal(themeTypes.normalizeSiteTheme("noel"), "christmas");
  assert.equal(themeTypes.normalizeSiteTheme("giang-sinh"), "christmas");
  assert.equal(themeTypes.normalizeSiteTheme("unknown", "default"), "default");
  assert.equal(themeTypes.normalizeSiteTheme(null, "christmas"), "christmas");
});

test("isAdminRoutePath keeps /admin isolated from seasonal themes", () => {
  assert.equal(themeTypes.isAdminRoutePath("/admin"), true);
  assert.equal(themeTypes.isAdminRoutePath("/admin/settings"), true);
  assert.equal(themeTypes.isAdminRoutePath("/"), false);
  assert.equal(themeTypes.isAdminRoutePath("/san-deal"), false);
  assert.equal(themeTypes.isAdminRoutePath("/ma-giam-gia"), false);
});

test("SITE_THEME_OPTIONS exposes both reusable default and christmas presets", () => {
  const ids = Array.from(themeTypes.SITE_THEME_OPTIONS, (o) => o.id);
  assert.deepEqual(ids, ["default", "christmas"]);
});

test("Christmas accent components render nothing in default theme and full accents in christmas theme", () => {
  function Probe() {
    const { theme, isChristmas } = useSiteTheme();
    return React.createElement(
      "div",
      { "data-theme": theme, "data-xmas": String(isChristmas) },
      React.createElement(SantaHatMark),
      React.createElement(UtilitySnowflake),
      React.createElement(ChristmasCornerBranches, { variant: "hero" }),
      React.createElement(ChristmasCalculatorDecor, { showGifts: true })
    );
  }

  const defaultHtml = renderToStaticMarkup(
    React.createElement(SiteThemeProvider, { initialTheme: "default" }, React.createElement(Probe))
  );
  assert.match(defaultHtml, /data-theme="default"/);
  assert.match(defaultHtml, /data-xmas="false"/);
  assert.doesNotMatch(defaultHtml, /xmas-santa-hat|xmas-utility-flake|pine-corner\.webp|snowman-peek\.webp/);

  const xmasHtml = renderToStaticMarkup(
    React.createElement(SiteThemeProvider, { initialTheme: "christmas" }, React.createElement(Probe))
  );
  assert.match(xmasHtml, /data-theme="christmas"/);
  assert.match(xmasHtml, /data-xmas="true"/);
  assert.match(xmasHtml, /xmas-santa-hat/);
  assert.match(xmasHtml, /xmas-utility-flake/);
  assert.match(xmasHtml, /pine-corner\.webp/);
  assert.match(xmasHtml, /snowman-peek\.webp/);
  assert.match(xmasHtml, /card-gifts\.webp/);
});

test("SiteThemeProvider forces default theme on /admin even when christmas is active", () => {
  const loadAdmin = loadTs({
    "next/navigation": {
      usePathname: () => "/admin",
      useSearchParams: () => new URLSearchParams(),
    },
  });
  const { SiteThemeProvider: AdminProvider, useSiteTheme: useAdminTheme } = loadAdmin(
    "app/components/site-theme-provider.tsx"
  );
  function Probe() {
    const { theme, savedTheme, isChristmas } = useAdminTheme();
    return React.createElement("span", {
      "data-theme": theme,
      "data-saved": savedTheme,
      "data-xmas": String(isChristmas),
    });
  }
  const html = renderToStaticMarkup(
    React.createElement(AdminProvider, { initialTheme: "christmas" }, React.createElement(Probe))
  );
  assert.match(html, /data-theme="default"/);
  assert.match(html, /data-saved="christmas"/);
  assert.match(html, /data-xmas="false"/);
});

test("ChristmasMusicPlayer defaults to enabled in christmas theme and stays hidden in default", () => {
  const defaultHtml = renderToStaticMarkup(
    React.createElement(
      SiteThemeProvider,
      { initialTheme: "default" },
      React.createElement(ChristmasMusicPlayer)
    )
  );
  assert.equal(defaultHtml, "");

  const xmasHtml = renderToStaticMarkup(
    React.createElement(
      SiteThemeProvider,
      { initialTheme: "christmas" },
      React.createElement(ChristmasMusicPlayer)
    )
  );
  assert.match(xmasHtml, /christmas-music-root/);
  assert.match(xmasHtml, /aria-label="Tắt nhạc nền Giáng Sinh"/);
  assert.match(xmasHtml, /aria-pressed="true"/);
  assert.match(xmasHtml, /M15\.54 8\.46/);
  assert.doesNotMatch(xmasHtml, /class="[^"]*\bmuted\b/);
  assert.match(xmasHtml, /<audio[^>]+src="\/audio\/christmas-bg\.mp3"/);
  assert.doesNotMatch(xmasHtml, /<audio[^>]*\bloop(?:=""|\s|>)/);
});

test("ChristmasMusicPlayer playlist includes both MP3 assets and randomizes without immediate repeat", () => {
  const {
    CHRISTMAS_AUDIO_TRACKS,
    pickRandomTrackIndex,
    pickNextRandomTrackIndex,
    pickNextTrackIndex,
  } = musicPlayerMod;

  assert.deepEqual(Array.from(CHRISTMAS_AUDIO_TRACKS), [
    "/audio/christmas-bg.mp3",
    "/audio/christmas-last-christmas.mp3",
  ]);

  for (const trackPath of CHRISTMAS_AUDIO_TRACKS) {
    const absPath = path.join(process.cwd(), "public", trackPath.replace(/^\/+/, ""));
    assert.ok(fs.existsSync(absPath), `Missing audio asset: ${absPath}`);
    assert.ok(fs.statSync(absPath).size > 100_000, `Audio asset too small: ${absPath}`);
  }

  assert.equal(pickRandomTrackIndex(2, () => 0.1), 0);
  assert.equal(pickRandomTrackIndex(2, () => 0.8), 1);

  // With 2 tracks, ending track 0 always rotates to track 1, and ending track 1 rotates to track 0
  assert.equal(pickNextRandomTrackIndex(0, 2, () => 0.2), 1);
  assert.equal(pickNextRandomTrackIndex(1, 2, () => 0.9), 0);

  // Sequential mode rotates in order (0 -> 1 -> 2 -> 0)
  assert.equal(pickNextTrackIndex(0, 3, "sequential"), 1);
  assert.equal(pickNextTrackIndex(1, 3, "sequential"), 2);
  assert.equal(pickNextTrackIndex(2, 3, "sequential"), 0);

  // With 3 tracks in random mode, next track is always different from current
  for (let cur = 0; cur < 3; cur++) {
    for (const r of [0, 0.49, 0.5, 0.99]) {
      const next = pickNextRandomTrackIndex(cur, 3, () => r);
      assert.notEqual(next, cur);
      assert.ok(next >= 0 && next < 3);
    }
  }
});

test("SiteMusicSettings validates audio URLs, normalizes volume/modes, and controls ChristmasMusicPlayer rendering", () => {
  assert.equal(themeTypes.isSafeAudioUrl("/audio/christmas-bg.mp3"), true);
  assert.equal(
    themeTypes.isSafeAudioUrl("https://abc.supabase.co/storage/v1/object/public/site-audio/song.mp3"),
    true
  );
  assert.equal(themeTypes.isSafeAudioUrl("javascript:alert(1)"), false);
  assert.equal(themeTypes.isSafeAudioUrl("http://insecure.example.com/song.mp3"), false);
  assert.equal(themeTypes.isSafeAudioUrl("https://127.0.0.1/song.mp3"), false);
  assert.equal(themeTypes.isSafeAudioUrl("/audio/../secret.mp3"), false);

  const normalized = themeTypes.normalizeSiteMusicSettings({
    enabled: true,
    scope: "all",
    playMode: "sequential",
    volume: 1.8,
    tracks: [
      { id: "ok1", title: "Bài custom", url: "https://cdn.example.com/a.mp3", enabled: true },
      { id: "dup", title: "Trùng URL", url: "https://cdn.example.com/a.mp3", enabled: true },
      { id: "bad", title: "XSS", url: "javascript:alert(1)", enabled: true },
    ],
  });
  assert.equal(normalized.volume, 1);
  assert.equal(normalized.scope, "all");
  assert.equal(normalized.playMode, "sequential");
  assert.equal(normalized.tracks.length, 1);
  assert.equal(normalized.tracks[0].url, "https://cdn.example.com/a.mp3");

  // Disabled music renders nothing even on christmas theme
  const disabledHtml = renderToStaticMarkup(
    React.createElement(
      SiteThemeProvider,
      {
        initialTheme: "christmas",
        initialMusic: { ...normalized, enabled: false },
      },
      React.createElement(ChristmasMusicPlayer)
    )
  );
  assert.equal(disabledHtml, "");

  // scope="all" with 1 custom track renders on default theme with loop enabled
  const customSingleHtml = renderToStaticMarkup(
    React.createElement(
      SiteThemeProvider,
      {
        initialTheme: "default",
        initialMusic: normalized,
      },
      React.createElement(ChristmasMusicPlayer)
    )
  );
  assert.match(customSingleHtml, /<audio[^>]+src="https:\/\/cdn\.example\.com\/a\.mp3"/);
  assert.match(customSingleHtml, /<audio[^>]*\bloop(?:=""|\s|>)/);
});
