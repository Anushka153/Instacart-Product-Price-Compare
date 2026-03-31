console.log('Background script loaded ✅');

const API_BASE = 'http://localhost:3000';

const STORES = [
  { name: "Woodman's", shopId: '361', zoneId: '493' },
  { name: 'Pick n Save', shopId: '773', zoneId: '493' },
  { name: 'Aldi', shopId: '18377', zoneId: '493' },
];

const GRAPHQL_HASH =
  '95c5336c23ebbb52b5d5c63c28b0bb8ef1ae5adc191c334883b357a94701ff59';

chrome.runtime.onInstalled.addListener(() => {
  console.log('Extension installed ✅');
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'FETCH_PRICES') {
    console.log('Received FETCH_PRICES for:', message.product);
    fetchPricesForProduct(
      message.product,
      message.currentStore,
      message.aiMode,
      message.zipcode,
      message.sessionToken
    )
      .then((results) => {
        console.log('Sending results:', results);
        sendResponse({ results });
      })
      .catch((err) => {
        console.error('Error:', err);
        sendResponse({ error: err.message });
      });
    return true;
  }
});

async function fetchPricesForProduct(
  productName,
  currentStore,
  aiMode,
  zipcode,
  sessionToken
) {
  console.log('Searching stores for:', productName, '| Current:', currentStore);

  // Search all stores from browser (has Instacart cookies)
  const results = await Promise.all(
    STORES.filter((s) => s.name !== currentStore).map((store) =>
      searchStore(store, productName, zipcode, sessionToken)
    )
  );

  const flat = results
    .flat()
    .filter(Boolean)
    .sort((a, b) => a.priceValue - b.priceValue);

  console.log('Raw results:', flat.length, 'items found');

  // AI mode — send to Next.js for Claude analysis
  if (aiMode) {
    console.log('AI mode on — sending to Claude');
    try {
      const response = await fetch(`${API_BASE}/api/price-compare`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productName, results: flat }),
      });
      const data = await response.json();
      return data.results;
    } catch (err) {
      console.error('Claude analysis failed:', err);
      return flat;
    }
  }

  return flat;
}

async function searchStore(store, query, zipcode = '53703', sessionToken) {
  try {
    const variables = {
      filters: [],
      action: null,
      query: query,
      pageViewId: crypto.randomUUID(),
      searchSource: 'search',
      disableReformulation: false,
      disableLlm: false,
      forceInspiration: false,
      orderBy: 'bestMatch',
      clusterId: null,
      includeDebugInfo: false,
      clusteringStrategy: null,
      contentManagementSearchParams: { itemGridColumnCount: 2 },
      shopId: store.shopId,
      postalCode: zipcode,
      zoneId: store.zoneId,
      first: 5,
    };

    if (sessionToken) {
      variables.retailerInventorySessionToken = sessionToken;
    }

    const url = `https://www.instacart.com/graphql?operationName=SearchResultsPlacements&variables=${encodeURIComponent(JSON.stringify(variables))}&extensions=${encodeURIComponent(
      JSON.stringify({
        persistedQuery: {
          version: 1,
          sha256Hash: GRAPHQL_HASH,
        },
      })
    )}`;

    console.log('Searching:', store.name);

    const res = await fetch(url, {
      credentials: 'include', // sends Instacart cookies
    });

    console.log(store.name, '| Status:', res.status);

    if (!res.ok) return null;

    const data = await res.json();
    console.log(
      store.name,
      'raw response:',
      JSON.stringify(data).substring(0, 500)
    );
    console.log(store.name, 'raw:', JSON.stringify(data).substring(0, 500));
    console.log(
      store.name,
      'placements:',
      JSON.stringify(
        data?.data?.searchResultsPlacements?.placements?.[0]
      ).substring(0, 500)
    );

    console.log(
      store.name,
      'content keys:',
      Object.keys(
        data?.data?.searchResultsPlacements?.placements?.[0]?.content || {}
      )
    );
    // Find where items/products are hiding
    const p = data?.data?.searchResultsPlacements?.placements;
    p?.forEach((placement, i) => {
      const keys = Object.keys(placement?.content || {});
      console.log(`Placement ${i} content keys:`, keys);
    });
    const placements = data?.data?.searchResultsPlacements?.placements || [];
    const items = placements
      .flatMap((p) => {
        return (
          p?.content?.items || p?.content?.featuredProducts || p?.items || []
        );
      })
      .filter((item) => item?.id && item?.name);

    console.log('Items at', store.name, ':', items.length);
    if (items.length > 0) {
      console.log('First item keys:', Object.keys(items[0]));
      console.log('First item:', JSON.stringify(items[0]).substring(0, 300));
    }

    console.log('Items at', store.name, ':', items.length);

    if (items.length === 0) return null;

    const item = items[0];
    console.log(store.name, 'price field:', item?.price);

    // Fix price extraction
    const priceData = item?.price;
    const priceString = priceData?.viewSection?.itemCard?.priceString;
    const unitPrice = priceData?.itemDetails?.pricePerUnitString || null;
    const productName = item?.name; // ← rename from 'name' to 'productName'
    const size = item?.size;

    console.log(
      store.name,
      '| productName:',
      productName,
      '| price:',
      priceString
    );

    if (!priceString || !productName) return null;

    return {
      store: store.name,
      productName: productName, // ← use productName
      price: priceString,
      priceValue: parseFloat(priceString.replace(/[^0-9.]/g, '')),
      unitPrice,
      size,
      confidence: null,
      isAlternative: false,
      matchNote: null,
    };

    return {
      store: store.name,
      productName: name,
      price: price,
      priceValue: parseFloat(price.replace(/[^0-9.]/g, '')),
      unitPrice,
      size,
      confidence: null,
      isAlternative: false,
      matchNote: null,
    };
  } catch (err) {
    console.error('Error at', store.name, ':', err);
    return null;
  }
}
// ```

// ---

// Save both files → refresh extension → hard refresh Instacart → open Service Worker console → navigate to product page.

// You should now see:
// ```
// Background script loaded ✅
// Received FETCH_PRICES for: Bonne Maman...
// Searching: Woodman's
// Woodman's | Status: 200
// Items at Woodman's: 5
