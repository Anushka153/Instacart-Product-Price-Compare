// Reconnect if extension context is lost
function safeSendMessage(message, callback) {
  try {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        console.log('Extension reloaded — refresh the page');
        const container = document.getElementById('ic-results');
        if (container) {
          container.innerHTML =
            '<div class="ic-empty">⚠️ Extension updated — press Cmd+R to refresh</div>';
        }
        return;
      }
      callback(response);
    });
  } catch (e) {
    console.log('Runtime error:', e);
  }
}

let lastUrl = location.href;
let sidebarInjected = false;

// Watch for URL changes (Instacart is a SPA)
const observer = new MutationObserver(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    sidebarInjected = false;
    handlePageChange();
  }
});

observer.observe(document.body, { subtree: true, childList: true });

// Run on initial load
handlePageChange();

function handlePageChange() {
  if (!isProductPage()) {
    console.log('Not a product page:', location.pathname);
    return;
  }

  console.log('Product page detected — trying to inject sidebar');
  let attempts = 0;

  const tryInject = () => {
    attempts++;
    console.log(`Attempt ${attempts} to find product`);

    const product = getProductDetails();

    if (product && !sidebarInjected) {
      console.log('Product found:', product);
      sidebarInjected = true;
      injectSidebar(product);
      fetchPrices(product, false);
    } else if (attempts < 10) {
      setTimeout(tryInject, 1000);
    } else {
      console.log('Failed after 10 attempts');
    }
  };

  tryInject();
}

function isProductPage() {
  return location.pathname.includes('/products/');
}

function getProductDetails() {
  const titleEl = document.querySelector('h2.e-1uk1gs8');
  const storeEl = document.querySelector('h2.e-oyhg9p');
  const sessionToken = getSessionToken();

  console.log('Title:', titleEl?.innerText);
  console.log('Store:', storeEl?.innerText);

  if (!titleEl) return null;

  return {
    name: titleEl.innerText.trim(),
    currentPrice: 'N/A',
    currentStore: storeEl ? storeEl.innerText.trim() : 'Current Store',
    zipcode: '53703',
    sessionToken,
  };
}

function getSessionToken() {
  try {
    const keys = Object.keys(localStorage);
    for (const key of keys) {
      if (key.includes('session') || key.includes('token')) {
        return localStorage.getItem(key);
      }
    }
  } catch (e) {}
  return null;
}

function injectSidebar(product) {
  const existing = document.getElementById('ic-price-sidebar');
  if (existing) existing.remove();

  const sidebar = document.createElement('div');
  sidebar.id = 'ic-price-sidebar';
  sidebar.innerHTML = `
    <div class="ic-header">
      <span>🛒 Price Compare</span>
      <button class="ic-close" onclick="document.getElementById('ic-price-sidebar').remove()">✕</button>
    </div>
    <div class="ic-product-name">${product.name}</div>
    <div class="ic-current">
      <span class="ic-store-label">Current store</span>
      <span class="ic-price">${product.currentPrice}</span>
    </div>
    <div class="ic-toggle-row">
      <span class="ic-toggle-label">🤖 AI Mode</span>
      <label class="ic-switch">
        <input type="checkbox" id="ic-ai-toggle">
        <span class="ic-slider"></span>
      </label>
    </div>
    <div class="ic-divider"></div>
    <div class="ic-results-label">Checking other stores...</div>
    <div id="ic-results" class="ic-results">
      <div class="ic-loading">
        <div class="ic-spinner"></div>
        Searching stores...
      </div>
    </div>
  `;

  document.body.appendChild(sidebar);

  document.getElementById('ic-ai-toggle').addEventListener('change', (e) => {
    const aiMode = e.target.checked;
    const resultsEl = document.getElementById('ic-results');
    resultsEl.innerHTML = `
      <div class="ic-loading">
        <div class="ic-spinner"></div>
        ${aiMode ? '🤖 AI analyzing...' : 'Searching stores...'}
      </div>`;
    fetchPrices(product, aiMode);
  });
}

function updateSidebar(results, aiMode) {
  const container = document.getElementById('ic-results');
  if (!container) return;

  if (!results || results.length === 0) {
    container.innerHTML =
      '<div class="ic-empty">No results found at other stores</div>';
    return;
  }

  const label = document.querySelector('.ic-results-label');
  if (label)
    label.innerText = `Found at ${results.length} store${results.length > 1 ? 's' : ''}`;

  container.innerHTML = results
    .map(
      (item, index) => `
    <div class="ic-store-item ${index === 0 ? 'ic-cheapest' : ''}">
      <div class="ic-store-info">
        ${index === 0 ? '<span class="ic-badge">Cheapest</span>' : ''}
        ${item.isAlternative ? '<span class="ic-badge ic-badge-alt">Alternative</span>' : ''}
        <span class="ic-store-name">${item.store}</span>
        <span class="ic-product-match">${item.productName}</span>
        ${aiMode && item.matchNote ? `<span class="ic-match-note">💡 ${item.matchNote}</span>` : ''}
      </div>
      <div class="ic-store-price">
        <span class="ic-price ${index === 0 ? 'ic-price-green' : ''}">${item.price}</span>
        ${item.unitPrice ? `<span class="ic-unit-price">${item.unitPrice}</span>` : ''}
        ${aiMode && item.confidence ? `<span class="ic-confidence">${item.confidence}% match</span>` : ''}
      </div>
    </div>
  `
    )
    .join('');
}

async function fetchPrices(product, aiMode = false) {
  safeSendMessage(
    {
      type: 'FETCH_PRICES',
      product: product.name,
      currentStore: product.currentStore,
      aiMode,
      zipcode: product.zipcode,
      sessionToken: product.sessionToken,
    },
    (response) => {
      if (response && response.results) {
        updateSidebar(response.results, aiMode);
      } else {
        const container = document.getElementById('ic-results');
        if (container) {
          container.innerHTML =
            '<div class="ic-empty">Could not fetch prices. Try again.</div>';
        }
      }
    }
  );
}
