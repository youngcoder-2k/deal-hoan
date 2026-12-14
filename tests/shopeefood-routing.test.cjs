const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const loadTs = require('./helpers/load-ts.cjs');

test('ShopeeFood universal URL maps /now-food/ to shopeefood.shopee.vn and wraps via s.shopee.vn/an_redir', () => {
  const load = loadTs({});
  const {
    toShopeeFoodUniversalUrl,
    buildShopeeFoodAffiliateUrl,
    isTrackableShopeeFoodUrl,
    isShopeeShortlinkUrl,
  } = load('lib/deals/affiliate.ts');

  // 1. Presale deals detail URL maps to shopeefood.shopee.vn/now-food/... (triggers utm_medium=affiliate_food)
  const rawDeal = 'https://shopeefood.vn/now-food/presale-deals-detail/3304425207541760?brandId=8934&merchantId=0&restaurantId=1170300&shareChannel=copy_link&stm_medium=referral&uls_trackid=57252ls500jv';
  const cleanDeal = toShopeeFoodUniversalUrl(rawDeal);
  assert.ok(cleanDeal.startsWith('https://shopeefood.shopee.vn/now-food/presale-deals-detail/3304425207541760'), 'Must map /now-food/presale-deals-detail to shopeefood.shopee.vn');
  assert.ok(cleanDeal.includes('restaurantId=1170300'), 'Must preserve restaurantId');
  assert.ok(cleanDeal.includes('brandId=8934'), 'Must preserve brandId');
  assert.ok(!cleanDeal.includes('shareChannel'), 'Must strip shareChannel tracking junk');
  assert.ok(!cleanDeal.includes('uls_trackid'), 'Must strip uls_trackid tracking junk');
  assert.equal(isTrackableShopeeFoodUrl(cleanDeal), true);
  assert.equal(isShopeeShortlinkUrl(cleanDeal), false, 'Canonical shopeefood.shopee.vn URL must not be treated as shortlink');

  // 2. Official ShopeeFood affiliate landing-page URL strips old affiliate params and keeps itemId/restaurantId
  const officialLanding = 'https://shopeefood.shopee.vn/now-food/affiliate/landing-page?brandId=0&itemId=15543617&mmp_pid=an_old&restaurantId=1000012429&utm_medium=affiliate_food&utm_content=ShopeeFood';
  const cleanLanding = toShopeeFoodUniversalUrl(officialLanding);
  assert.equal(cleanLanding, 'https://shopeefood.shopee.vn/now-food/affiliate/landing-page?brandId=0&itemId=15543617&restaurantId=1000012429');
  assert.equal(isTrackableShopeeFoodUrl(cleanLanding), true);

  // 3. Shopee/ShopeeFood /now-food/shop/:id maps to official affiliate landing-page
  //    (shopeefood.shopee.vn/now-food/shop/:id fails TRANSFER_PAGE and loops to shopeefood.vn/welcome)
  const shopeeShop = 'https://shopee.vn/universal-link/now-food/shop/1170300';
  const cleanShop = toShopeeFoodUniversalUrl(shopeeShop);
  assert.equal(
    cleanShop,
    'https://shopeefood.shopee.vn/now-food/affiliate/landing-page?brandId=0&restaurantId=1170300',
    'Must map /now-food/shop/:id to shopeefood.shopee.vn/now-food/affiliate/landing-page?brandId=0&restaurantId=:id'
  );

  // 3b. Dish share URL maps to official affiliate landing-page with itemId + restaurantId
  const dishUrl = 'https://shopeefood.shopee.vn/now-food/dish/994427/290603726?restaurantId=994427&shareChannel=copy_link';
  assert.equal(
    toShopeeFoodUniversalUrl(dishUrl),
    'https://shopeefood.shopee.vn/now-food/affiliate/landing-page?brandId=0&itemId=290603726&restaurantId=994427',
    'Must map /now-food/dish/:restaurantId/:itemId to official affiliate landing-page'
  );

  // 3c. Collection detail page stays intact on shopeefood.shopee.vn
  const collectionUrl = 'https://shopeefood.shopee.vn/now-food/collection-detail-page/24198?utm_medium=affiliate_food';
  assert.equal(
    toShopeeFoodUniversalUrl(collectionUrl),
    'https://shopeefood.shopee.vn/now-food/collection-detail-page/24198',
    'Must preserve /now-food/collection-detail-page/:id'
  );

  // 3d. parseSlugFromUrl must not render "Landing Page" for affiliate/landing-page URLs
  const { parseSlugFromUrl } = load('lib/deals/resolve.ts');
  assert.equal(
    parseSlugFromUrl(cleanShop),
    'Quán ăn ShopeeFood #1170300',
    'parseSlugFromUrl must extract restaurantId from affiliate/landing-page'
  );

  // 4. City restaurant path stays on shopeefood.vn (web route) and is flagged non-trackable
  const cityPath = 'https://shopeefood.vn/ho-chi-minh/tra-sua-mixue-nguyen-trai?fbclid=xyz';
  const cleanCity = toShopeeFoodUniversalUrl(cityPath);
  assert.equal(cleanCity, 'https://shopeefood.vn/ho-chi-minh/tra-sua-mixue-nguyen-trai', 'Must preserve city restaurant path');
  assert.equal(isTrackableShopeeFoodUrl(cleanCity), false, 'Raw web shopeefood.vn/<city>/<slug> is not trackable via an_redir');

  // 5. Affiliate URL wraps shopeefood.shopee.vn/now-food/... via official s.shopee.vn/an_redir with sub_id + affiliate_id
  //    (s.shopee.vn keeps utm_medium=affiliate_food AND invokes shopeevn://reactPath with top-level tracking params)
  const affiliateUrl = buildShopeeFoodAffiliateUrl(rawDeal, { subId: '12345', affiliateId: '17333200656' });
  const parsedAff = new URL(affiliateUrl);
  assert.equal(parsedAff.origin + parsedAff.pathname, 'https://s.shopee.vn/an_redir');
  assert.equal(parsedAff.searchParams.get('sub_id'), 'dh12345');
  assert.equal(parsedAff.searchParams.get('affiliate_id'), '17333200656');
  assert.equal(isShopeeShortlinkUrl(affiliateUrl), false, 's.shopee.vn/an_redir must not be treated as shortlink');
  const originLink = parsedAff.searchParams.get('origin_link') || '';
  assert.ok(originLink.startsWith('https://shopeefood.shopee.vn/now-food/presale-deals-detail/3304425207541760'));
  assert.ok(originLink.includes('restaurantId=1170300'));

  // Re-wrapping an already-wrapped an_redir URL (including legacy spf.shopee.vn/an_redir) must not double-wrap
  const rewrapped = buildShopeeFoodAffiliateUrl(affiliateUrl, { subId: '99999', affiliateId: '17333200656' });
  const parsedRewrapped = new URL(rewrapped);
  assert.equal(parsedRewrapped.origin + parsedRewrapped.pathname, 'https://s.shopee.vn/an_redir');
  assert.equal(parsedRewrapped.searchParams.get('sub_id'), 'dh99999');
  assert.equal(parsedRewrapped.searchParams.get('origin_link'), originLink);

  const legacySpfWrapped = affiliateUrl.replace('https://s.shopee.vn/an_redir', 'https://spf.shopee.vn/an_redir');
  const upgraded = buildShopeeFoodAffiliateUrl(legacySpfWrapped, { subId: '99999', affiliateId: '17333200656' });
  assert.equal(upgraded, rewrapped);
});

test('CashbackReceipt renders ShopeeFood as up-to rate for participating Affiliate restaurants', () => {
  const react = require('react');
  const reactStub = { ...react, useState: (init) => [typeof init === 'function' ? init() : init, () => {}] };
  const iconStub = (props) => ({ type: 'icon', props });
  const cssProxy = new Proxy({}, { get: (_, prop) => (prop === 'default' || prop === '__esModule') ? cssProxy : String(prop) });
  const load = loadTs({
    react: reactStub,
    'next/image': (props) => ({ type: 'img', props }),
    '@/public/brand/shopeefood-logo.png': '/brand/shopeefood-logo.png',
    '@phosphor-icons/react/dist/csr/ArrowRight': { ArrowRightIcon: iconStub },
    '@phosphor-icons/react/dist/csr/ArrowClockwise': { ArrowClockwiseIcon: iconStub },
    '@phosphor-icons/react/dist/csr/ArrowArcRight': { ArrowArcRightIcon: iconStub },
    '@phosphor-icons/react/dist/csr/Check': { CheckIcon: iconStub },
    '@phosphor-icons/react/dist/csr/Copy': { CopyIcon: iconStub },
    '@phosphor-icons/react/dist/csr/CurrencyCircleDollar': { CurrencyCircleDollarIcon: iconStub },
    '@phosphor-icons/react/dist/csr/Sparkle': { SparkleIcon: iconStub },
    '@phosphor-icons/react/dist/csr/ShoppingCart': { ShoppingCartIcon: iconStub },
    '@phosphor-icons/react/dist/csr/Link': { LinkIcon: iconStub },
    '@phosphor-icons/react/dist/csr/Percent': { PercentIcon: iconStub },
    '@phosphor-icons/react/dist/csr/Ticket': { TicketIcon: iconStub },
    '@phosphor-icons/react/dist/csr/CaretRight': { CaretRightIcon: iconStub },
    '@phosphor-icons/react/dist/csr/X': { XIcon: iconStub },
    '@phosphor-icons/react/dist/csr/Play': { PlayIcon: iconStub },
    '@phosphor-icons/react/dist/csr/PlayCircle': { PlayCircleIcon: iconStub },
    [path.resolve(__dirname, '../app/components/guide-video.module.css')]: cssProxy,
    [path.resolve(__dirname, '../app/components/coupon-sheet.module.css')]: cssProxy,
    [path.resolve(__dirname, '../app/home-redesign.module.css')]: cssProxy,
    '@/lib/deals/format': {
      formatPrice: (num) => `${(num || 0).toLocaleString('vi-VN')}đ`,
    },
  });

  const { CashbackReceipt } = load('app/components/cashback-hero.tsx');
  const foodProduct = {
    name: 'Quán ngon ShopeeFood',
    price: 0,
    cashback: 0,
    cashbackRate: 7.0,
    platform: 'ShopeeFood',
    trackedLink: 'https://s.shopee.vn/an_redir?origin_link=https%3A%2F%2Fshopeefood.shopee.vn%2Fnow-food%2Fshop%2F1170300&affiliate_id=17333200656&sub_id=dh123',
  };

  const vnode = CashbackReceipt({
    product: foodProduct,
    trackedLink: foodProduct.trackedLink,
    copied: false,
    onCopy: () => {},
    onBuy: () => {},
    onClear: () => {},
    isLoggedIn: true,
  });

  // Verify button says "Đặt món ngay"
  const buyBtn = vnode.props.children.find(
    (c) => c && c.props && (c.props.className?.includes('buyButton') || (Array.isArray(c.props.children) && c.props.children.some((x) => typeof x === 'string' && x.includes('Đặt món ngay'))))
  );
  assert.ok(buyBtn, 'ShopeeFood buy button must exist');
  assert.ok(buyBtn.props.children.includes('Đặt món ngay'), 'Button text must be "Đặt món ngay"');
  assert.equal(buyBtn.props.href, foodProduct.trackedLink, 'Must point to canonical ShopeeFood restaurant tracked link');

  // Verify receipt string does not contain flat fake 4.000 or 65.000
  const jsonStr = JSON.stringify(vnode);
  assert.ok(!jsonStr.includes('4.000'), 'ShopeeFood card must not contain hardcoded 4.000đ');
  assert.ok(!jsonStr.includes('65.000'), 'ShopeeFood card must not contain hardcoded 65.000đ');
  assert.ok(jsonStr.includes('Hoàn đến 7%'), 'ShopeeFood card must honestly display Hoàn đến 7%');
  assert.ok(jsonStr.includes('Tùy quán tham gia ShopeeFood Affiliate'), 'ShopeeFood card must clarify affiliate restaurant condition');
  assert.ok(jsonStr.includes('Đơn đặt món ShopeeFood'), 'ShopeeFood card must describe price as restaurant order');
});

test('ShopeeFood shortlinks (vn.shp.ee, s.shopee.vn, spf.shopee.vn, shopeefood.vn/u/) resolve safely without error_page or 404 mangling', async () => {
  const load = loadTs({});
  const {
    extractUrlFromText,
    isShopeeFoodUrl,
    resolveShopeeShortlink,
    toShopeeFoodUniversalUrl,
    buildShopeeFoodAffiliateUrl,
  } = load('lib/deals/affiliate.ts');

  // 1. Bare ShopeeFood URL inside Vietnamese share text
  assert.equal(
    extractUrlFromText('Đặt món ngon cùng mình: shopeefood.vn/u/abc123!'),
    'https://shopeefood.vn/u/abc123'
  );
  assert.equal(
    extractUrlFromText('Quán này ngon nè spf.shopee.vn/7fXyZ123'),
    'https://spf.shopee.vn/7fXyZ123'
  );

  // 2. vn.shp.ee redirecting to ShopeeFood universal-link stops before login/verify gate
  const hops = [];
  const mockFetcher = async (url) => {
    hops.push(url);
    if (url === 'https://vn.shp.ee/food123') {
      return new Response('', {
        status: 302,
        headers: { location: 'https://shopee.vn/universal-link/now-food/shop/1170300?utm_source=share' },
      });
    }
    if (url === 'https://spf.shopee.vn/broken123') {
      return new Response('', {
        status: 307,
        headers: { location: 'https://shope.ee/error_page' },
      });
    }
    if (url === 'https://s.shopee.vn/ulsfood') {
      return new Response(
        '<html><script>var deepLinkUrl="shopeevn://home?url=https%3A%2F%2Fshopeefood.vn%2Fnow-food%2Fshop%2F998877";</script></html>',
        { status: 200, headers: { 'content-type': 'text/html' } }
      );
    }
    return new Response('', { status: 404 });
  };

  const resolvedFood = await resolveShopeeShortlink('https://vn.shp.ee/food123', { fetcher: mockFetcher });
  assert.equal(resolvedFood, 'https://shopee.vn/universal-link/now-food/shop/1170300?utm_source=share');
  assert.equal(isShopeeFoodUrl(resolvedFood), true);

  // 3. spf.shopee.vn redirecting to error_page keeps original spf.shopee.vn host (never shopeefood.vn/error_page or shopeefood.vn/broken123)
  const resolvedBroken = await resolveShopeeShortlink('https://spf.shopee.vn/broken123', { fetcher: mockFetcher });
  assert.equal(resolvedBroken, 'https://spf.shopee.vn/broken123');
  const universalSpf = toShopeeFoodUniversalUrl(resolvedBroken);
  assert.equal(universalSpf, 'https://spf.shopee.vn/broken123');
  assert.equal(toShopeeFoodUniversalUrl('https://shopeefood.vn/error_page'), 'https://shopeefood.shopee.vn/now-food');

  // 4. s.shopee.vn returning ULS HTML bridge page extracts embedded shopeefood.vn destination
  const resolvedUls = await resolveShopeeShortlink('https://s.shopee.vn/ulsfood', { fetcher: mockFetcher });
  assert.equal(resolvedUls, 'https://shopeefood.vn/now-food/shop/998877');
  assert.equal(isShopeeFoodUrl(resolvedUls), true);

  // 4b. Mobile ULS HTML on shopeefood.vn/u/<code> ignores self og:url and App Store httpUrl, extracts deepLinkUrl target
  const mobileShortFetcher = async () =>
    new Response(
      '<html><head><title>Ding Tea - Big C Thăng Long</title><meta property="og:url" content="https://shopeefood.vn/u/grSjbzk"><meta property="og:image" content="https://down-vn.img.susercontent.com/test"></head><script>var CONFIG={httpUrl:"https:\\/\\/apps.apple.com\\/vn\\/app\\/shopeefood-food-delivery\\/id1137866760",deepLinkUrl:"deliverynow:\\/\\/rn\\/@shopee-rn\\/buyer-app-only\\/TRANSFER_PAGE?uls_trackid=123\\u0026url=https%3A%2F%2Fshopeefood.vn%2Fnow-food%2Fshop%2F181027%3FshareChannel%3Dcopy_link",fallbackTime:3000};</script></html>',
      { status: 200, headers: { 'content-type': 'text/html' } }
    );
  const resolvedMobileShort = await resolveShopeeShortlink('https://shopeefood.vn/u/grSjbzk', { fetcher: mobileShortFetcher });
  assert.equal(resolvedMobileShort, 'https://shopeefood.vn/now-food/shop/181027?shareChannel=copy_link');

  // 5. buildShopeeFoodAffiliateUrl maps /now-food/shop/998877 to affiliate/landing-page and wraps through s.shopee.vn/an_redir
  const aff = buildShopeeFoodAffiliateUrl(resolvedUls, { subId: '1f162a51-8baa-404e-b16a-ca4e2d2c4b8d' });
  assert.ok(aff.startsWith('https://s.shopee.vn/an_redir?'));
  assert.equal(
    new URL(aff).searchParams.get('origin_link'),
    'https://shopeefood.shopee.vn/now-food/affiliate/landing-page?brandId=0&restaurantId=998877'
  );
  assert.ok(aff.includes('affiliate_id=17333200656'));
  assert.ok(aff.includes('sub_id=dh1f162a518baa404eb16aca4e2d2c4b8d'));
  assert.equal(isShopeeFoodUrl(aff), true);

  // Legacy broken an_redir wrapping shopeefood.shopee.vn/now-food/shop/:id auto-upgrades when rebuilt
  const legacyBroken = 'https://s.shopee.vn/an_redir?origin_link=https%3A%2F%2Fshopeefood.shopee.vn%2Fnow-food%2Fshop%2F1285682&affiliate_id=17333200656&sub_id=old';
  const upgradedShop = buildShopeeFoodAffiliateUrl(legacyBroken, { subId: 'new123' });
  assert.equal(
    new URL(upgradedShop).searchParams.get('origin_link'),
    'https://shopeefood.shopee.vn/now-food/affiliate/landing-page?brandId=0&restaurantId=1285682'
  );
  assert.equal(new URL(upgradedShop).searchParams.get('sub_id'), 'dhnew123');
});

test('ShopeeFood enriches real brandId, unwraps MMP/apprl links, and rejects AppS/AccS share tokens in sub_id', async () => {
  const load = loadTs({});
  const {
    isShopeeFoodUrl,
    extractShopeeFoodRestaurantId,
    toShopeeFoodUniversalUrl,
    buildShopeeFoodAffiliateUrl,
    resolveShopeeShortlink,
    parseUserIdFromSubId,
  } = load('lib/deals/affiliate.ts');
  const { lookupAddLiveTagShopeeFoodStore } = load('lib/deals/providers/addlivetag.ts');

  // 1. Real brandId enrichment via options.brandId
  assert.equal(extractShopeeFoodRestaurantId('https://shopeefood.vn/now-food/shop/181027?shareChannel=copy_link'), '181027');
  assert.equal(extractShopeeFoodRestaurantId('https://shopeefood.shopee.vn/now-food/dish/994427/290603726'), '994427');
  assert.equal(
    toShopeeFoodUniversalUrl('https://shopeefood.vn/now-food/shop/181027', { brandId: 3360 }),
    'https://shopeefood.shopee.vn/now-food/affiliate/landing-page?brandId=3360&restaurantId=181027'
  );
  const affWithBrand = buildShopeeFoodAffiliateUrl('https://shopeefood.vn/now-food/shop/181027', {
    subId: '1f162a51-8baa-404e-b16a-ca4e2d2c4b8d',
    brandId: 3360,
  });
  assert.equal(
    new URL(affWithBrand).searchParams.get('origin_link'),
    'https://shopeefood.shopee.vn/now-food/affiliate/landing-page?brandId=3360&restaurantId=181027'
  );

  // 2. Shopee MMP uls_click URL with utm_medium=affiliate_food and base64 mmp_sub1
  const innerReactPath =
    'reactPath?navigate_url=' +
    encodeURIComponent('https://shopeefood.shopee.vn/now-food/affiliate/landing-page?brandId=8934&restaurantId=1170300') +
    '&path=shopee/TRANSFER_PAGE';
  const mmpUrl = `https://mmp.shopee.vn/mmp/v1/uls_click?brandId=0&restaurantId=1170300&utm_medium=affiliate_food&mmp_sub1=${encodeURIComponent(
    Buffer.from(innerReactPath, 'utf8').toString('base64')
  )}`;
  assert.equal(isShopeeFoodUrl(mmpUrl), true);
  assert.equal(
    toShopeeFoodUniversalUrl(mmpUrl),
    'https://shopeefood.shopee.vn/now-food/affiliate/landing-page?brandId=8934&restaurantId=1170300'
  );

  // 3. Double-encoded apprl TRANSFER_PAGE inside deepLinkUrl
  const apprlEncoded = encodeURIComponent(
    'rn/@shopee-rn/platform/TRANSFER_PAGE?url=' +
      encodeURIComponent('https://shopeefood.shopee.vn/now-food/dish/994427/290603726')
  );
  const apprlFetcher = async () =>
    new Response(
      `<html><script>var CONFIG={httpUrl:"https:\\/\\/apps.apple.com\\/vn\\/app\\/id959841449",deepLinkUrl:"shopeevn:\\/\\/main?apprl=${apprlEncoded}&push=1"};</script></html>`,
      { status: 200, headers: { 'content-type': 'text/html' } }
    );
  const resolvedApprl = await resolveShopeeShortlink('https://spf.shopee.vn/apprl123', { fetcher: apprlFetcher });
  assert.equal(resolvedApprl, 'https://shopeefood.shopee.vn/now-food/dish/994427/290603726');

  // 4. parseUserIdFromSubId parses Format A ("dh<32hex>----") and REJECTS Format B ("<hex32>-AppS-ios-1480")
  assert.equal(
    parseUserIdFromSubId('dh1f162a518baa404eb16aca4e2d2c4b8d----'),
    '1f162a51-8baa-404e-b16a-ca4e2d2c4b8d'
  );
  assert.equal(parseUserIdFromSubId('0123456789abcdef0123456789abcdef-AppS-ios-1480'), null);
  assert.equal(parseUserIdFromSubId('9876543210987654-AccS-webapp'), null);
  assert.equal(parseUserIdFromSubId('----'), null);

  // 5. lookupAddLiveTagShopeeFoodStore maps real store.php response
  const storeRes = await lookupAddLiveTagShopeeFoodStore('181027', {
    fetcher: async () =>
      Response.json({
        status: 'ok',
        count: 1,
        data: [
          {
            delivery_id: 15918,
            restaurant_id: 181027,
            brand_id: 3360,
            name: 'Ding Tea - Big C Thăng Long',
            address: '222 Trần Duy Hưng, Hà Nội',
            url: 'https://shopeefood.vn/ha-noi/ding-tea-big-c-thang-long',
            logo_mms_img_id: 'vn-11134513-7ra0g-m78vurcq6r4ob9',
            has_contract: true,
          },
        ],
      }),
  });
  assert.equal(storeRes.brandId, 3360);
  assert.equal(storeRes.name, 'Ding Tea - Big C Thăng Long');
  assert.equal(storeRes.imageUrl, 'https://down-vn.img.susercontent.com/vn-11134513-7ra0g-m78vurcq6r4ob9');
});
