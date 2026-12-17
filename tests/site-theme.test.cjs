const { test } = require("node:test");
const assert = require("node:assert/strict");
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
const ChristmasMusicPlayer = load("app/components/christmas-music-player.tsx").default;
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
});
