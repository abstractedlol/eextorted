"use strict";

const siteIcon = document.getElementById("site-icon");
document.querySelectorAll("[data-mascot]").forEach((image) => {
  image.src = siteIcon.href;
});

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const backgroundVideo = document.getElementById("bg-video");

function updateBackground() {
  if (reducedMotion.matches) backgroundVideo.pause();
  else backgroundVideo.play().catch(() => {});
}

reducedMotion.addEventListener("change", updateBackground);
updateBackground();

const apiStrip = document.querySelector(".api-strip");
const apiViewport = apiStrip.querySelector(".api-strip-viewport");
const apiTrack = apiStrip.querySelector(".api-strip-track");
const apiToggle = apiStrip.querySelector(".api-strip-toggle");
const apiList = apiTrack.firstElementChild;

function fitTicker() {
  if (!apiStrip.classList.contains("is-animated")) return;
  const listWidth = apiList.getBoundingClientRect().width;
  if (!listWidth) return;
  const copies = 1 + Math.ceil(apiViewport.clientWidth / listWidth);
  apiTrack.style.setProperty("--ticker-distance", `-${listWidth}px`);
  apiTrack.style.setProperty("--ticker-duration", `${listWidth / 32}s`);

  while (apiTrack.children.length < copies) {
    const repeat = apiList.cloneNode(true);
    repeat.setAttribute("aria-hidden", "true");
    apiTrack.append(repeat);
  }
  while (apiTrack.children.length > copies) apiTrack.lastElementChild.remove();
}

function updateTickerMotion() {
  const animate = !reducedMotion.matches;
  apiStrip.classList.toggle("is-animated", animate);
  apiToggle.hidden = !animate;
  if (animate) fitTicker();
  else apiTrack.replaceChildren(apiList);
}

apiToggle.addEventListener("click", () => {
  const paused = apiStrip.classList.toggle("is-paused");
  apiToggle.setAttribute("aria-label", paused ? "Resume ticker" : "Pause ticker");
});
reducedMotion.addEventListener("change", updateTickerMotion);
updateTickerMotion();
const tickerObserver = new ResizeObserver(fitTicker);
tickerObserver.observe(apiViewport);
tickerObserver.observe(apiList);

const profileResult = document.getElementById("profile-result");
const profileSearch = document.getElementById("profile-search");
const profileQuery = document.getElementById("profile-query");
const profileSearchButton = profileSearch.querySelector("button");
const profileFeedback = document.getElementById("profile-feedback");
const dashboardPreview = document.querySelector(".dashboard-preview");
const exampleUsername = "alex.morgan";
let activeAccount = null;
let profileIntroObserver;
let profileIntroTimer;
let profileIntroActive = false;

function stopProfileIntro() {
  if (!profileIntroActive) return false;
  profileIntroActive = false;
  clearTimeout(profileIntroTimer);
  profileIntroObserver.disconnect();
  profileSearch.removeAttribute("aria-busy");
  profileSearchButton.textContent = "Search";
  return true;
}

function showProfileResult(found) {
  profileResult.hidden = !found;
  profileFeedback.hidden = found;
  profileFeedback.textContent = found ? "" : "No local profile matched that username.";
}

profileSearch.addEventListener("submit", (event) => {
  event.preventDefault();
  const wasTyping = stopProfileIntro();
  const query = profileQuery.value.trim().replace(/^@/, "").toLowerCase();
  const found = query === exampleUsername;
  profileResult.classList.toggle("intro-result", wasTyping && found);
  showProfileResult(found);
});

function interruptProfileIntro() {
  if (!stopProfileIntro()) return;
  profileQuery.value = "";
  showProfileResult(true);
}

function playProfileIntro() {
  const handle = `@${exampleUsername}`;
  let length = 0;

  function typeNextCharacter() {
    profileQuery.value = handle.slice(0, ++length);
    if (length < handle.length) {
      profileIntroTimer = setTimeout(typeNextCharacter, 58);
      return;
    }
    profileSearch.setAttribute("aria-busy", "true");
    profileSearchButton.textContent = "Searching…";
    profileIntroTimer = setTimeout(() => profileSearch.requestSubmit(), 290);
  }

  profileIntroTimer = setTimeout(typeNextCharacter, 300);
}

if ("IntersectionObserver" in window && !reducedMotion.matches && !profileQuery.value) {
  profileIntroActive = true;
  profileResult.hidden = true;
  profileIntroObserver = new IntersectionObserver(([entry]) => {
    if (!profileIntroActive || !entry.isIntersecting) return;
    profileIntroObserver.disconnect();
    playProfileIntro();
  }, { threshold: 0.6 });
  profileIntroObserver.observe(profileSearch);
  profileQuery.addEventListener("focus", interruptProfileIntro);
  reducedMotion.addEventListener("change", (event) => {
    if (event.matches) interruptProfileIntro();
  });
}

const authDialog = document.getElementById("auth-dialog");
const authForm = document.getElementById("auth-form");
const authMessage = document.getElementById("auth-message");
const authSubmit = document.getElementById("auth-submit");
const authUsername = document.getElementById("auth-username");
const authPassword = document.getElementById("auth-password");
const authDisplayName = document.getElementById("auth-display-name");
const authSwitch = document.getElementById("auth-switch");
const authButtons = [...document.querySelectorAll("[data-auth-mode]")];
const accountName = document.getElementById("account-name");
const logout = document.getElementById("account-logout");
let authMode = "login";
let pendingCheckoutPlan = null;
let checkoutAddresses = null;
const LOCAL_ACCOUNTS_KEY = "extorted_accounts";
const LOCAL_SESSION_KEY = "extorted_session";
const LOCAL_SESSION_LIFETIME = 12 * 60 * 60 * 1000;
const FALLBACK_CHECKOUT_ADDRESSES = {
  LTC: "LZPj3SGiq1aDTb87J3nZt8F5J3LqJdepcy",
  SOL: "HfRnVz5Y63KkVVhhTYVXVfgWiG3fcoubEQQCMXyDsPkY",
  USDT: "0x62F1b1E0fC62ec04054260580D8E908A04C5e0cA",
  BTC: "bc1qlplrkz2qcegkn3v3tfqmtrhpgkuzmdnp4e327r",
};
const memoryStorage = new Map();
let useLocalAccountStore = window.location.protocol === "file:";

function readStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return memoryStorage.has(key) ? memoryStorage.get(key) : fallback;
  }
}

function writeStorage(key, value) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    if (value === null) memoryStorage.delete(key);
    else memoryStorage.set(key, value);
  }
}

function randomHex(bytes) {
  const buf = new Uint8Array(bytes);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(buf);
  else for (let i = 0; i < bytes; i++) buf[i] = Math.floor(Math.random() * 256);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashLocalPassword(password, salt) {
  const input = `${salt}:${password}`;
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

function localAccountProfile({ username, name, joined }) {
  return { username, name, joined };
}

async function requestLocalAccount(endpoint, payload = {}) {
  const accounts = readStorage(LOCAL_ACCOUNTS_KEY, {});
  if (endpoint === "session") {
    const session = readStorage(LOCAL_SESSION_KEY, null);
    if (!session || session.expires <= Date.now()) {
      writeStorage(LOCAL_SESSION_KEY, null);
      return null;
    }
    const account = accounts[session.username];
    return account ? localAccountProfile(account) : null;
  }
  if (endpoint === "logout") {
    writeStorage(LOCAL_SESSION_KEY, null);
    return null;
  }

  const username = typeof payload.username === "string" ? payload.username.trim().toLowerCase() : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  if (!/^[a-z0-9_][a-z0-9._]{2,23}$/.test(username) || password.length < 8 || password.length > 128) {
    throw new Error("Use a valid username and a password of 8–128 characters.");
  }

  let account = accounts[username];
  if (endpoint === "signup") {
    const name = typeof payload.name === "string" ? payload.name.trim() : "";
    if (name.length > 40) throw new Error("Display names can have up to 40 characters.");
    if (username === "alex.morgan" || account) throw new Error("That username is taken.");
    const salt = randomHex(16);
    const hash = await hashLocalPassword(password, salt);
    account = { username, name: name || username, joined: new Date().toISOString().slice(0, 10), salt, hash };
    accounts[username] = account;
    writeStorage(LOCAL_ACCOUNTS_KEY, accounts);
  } else {
    if (!account || await hashLocalPassword(password, account.salt) !== account.hash) {
      throw new Error("Incorrect username or password.");
    }
  }

  writeStorage(LOCAL_SESSION_KEY, { username, expires: Date.now() + LOCAL_SESSION_LIFETIME });
  return localAccountProfile(account);
}

function showAccount(account) {
  activeAccount = account;
  authButtons.forEach((button) => { button.hidden = Boolean(account); });
  accountName.textContent = account ? `@${account.username}` : "";
  accountName.hidden = !account;
  logout.hidden = !account;
  if (!account) {
    checkoutAddresses = null;
    if (typeof checkoutAddress !== "undefined") checkoutAddress.textContent = "";
    if (typeof checkoutDialog !== "undefined" && checkoutDialog.open) checkoutDialog.close();
  }
}

function selectAuth(mode) {
  authMode = mode;
  const signup = mode === "signup";
  const action = signup ? "Sign up" : "Log in";
  document.getElementById("auth-title").textContent = signup ? "Create an account" : action;
  document.getElementById("auth-name-field").hidden = !signup;
  authPassword.autocomplete = signup ? "new-password" : "current-password";
  authPassword.value = "";
  authSubmit.textContent = action;
  authSwitch.textContent = signup ? "Already have an account? Log in" : "Create an account";
  authMessage.hidden = true;
}

async function requestAccount(endpoint, payload) {
  if (useLocalAccountStore) return requestLocalAccount(endpoint, payload);
  let response;
  try {
    response = await fetch(`/api/${endpoint}`, payload === undefined ? undefined : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    useLocalAccountStore = true;
    return requestLocalAccount(endpoint, payload);
  }
  if (!response.headers.get("Content-Type")?.includes("application/json")) {
    useLocalAccountStore = true;
    return requestLocalAccount(endpoint, payload);
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result.account;
}

authButtons.forEach((button) => {
  button.addEventListener("click", () => {
    selectAuth(button.dataset.authMode);
    authDialog.showModal();
    authUsername.focus();
  });
});
authSwitch.addEventListener("click", () => {
  selectAuth(authMode === "login" ? "signup" : "login");
  authUsername.focus();
});
document.getElementById("auth-close").addEventListener("click", () => authDialog.close());
authDialog.addEventListener("close", () => {
  pendingCheckoutPlan = null;
  authForm.reset();
});
authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  authSubmit.disabled = true;
  authSwitch.disabled = true;
  authMessage.hidden = true;
  try {
    const account = await requestAccount(authMode, {
      username: authUsername.value,
      password: authPassword.value,
      name: authDisplayName.value,
    });
    const planToOpen = pendingCheckoutPlan;
    pendingCheckoutPlan = null;
    showAccount(account);
    authDialog.close();
    if (planToOpen) {
      await openCheckout(planToOpen);
    } else {
      logout.focus();
    }
  } catch (error) {
    authMessage.textContent = error.message;
    authMessage.hidden = false;
  } finally {
    authSubmit.disabled = false;
    authSwitch.disabled = false;
  }
});
logout.addEventListener("click", async () => {
  logout.disabled = true;
  try {
    showAccount(await requestAccount("logout", {}));
    authButtons[0].focus();
  } catch (error) {
    profileFeedback.textContent = error.message;
    profileFeedback.hidden = false;
  } finally {
    logout.disabled = false;
  }
});
const sessionReady = requestAccount("session").then((account) => {
  if (account && !activeAccount) showAccount(account);
}).catch(() => {});

const previewButtons = [...document.querySelectorAll(".preview-tabs button")];
previewButtons.forEach((button) => {
  button.addEventListener("click", () => {
    if (button.getAttribute("aria-pressed") === "true") return;
    previewButtons.forEach((tab) => {
      const selected = tab === button;
      tab.setAttribute("aria-pressed", String(selected));
      const panel = document.getElementById(tab.getAttribute("aria-controls"));
      panel.hidden = !selected;
      panel.classList.toggle("tab-activated", selected);
    });
  });
});

if ("IntersectionObserver" in window && !reducedMotion.matches) {
  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach(({ isIntersecting, target }) => {
      if (!isIntersecting) return;
      target.classList.remove("pending");
      target.classList.add("entered");
      revealObserver.unobserve(target);
    });
  }, { threshold: 0.05 });

  document.querySelectorAll(".reveal, .dashboard-preview, .api-strip, .metric-box, .tool-box").forEach((element) => {
    element.classList.add("reveal", "pending");
    revealObserver.observe(element);
  });

  document.querySelectorAll('a[href="#dashboard-preview"]').forEach((link) => {
    link.addEventListener("click", () => {
      if (reducedMotion.matches) return;
      dashboardPreview.querySelector(".tab-activated")?.classList.remove("tab-activated");
      dashboardPreview.classList.remove("entered");
      dashboardPreview.classList.add("pending");
      revealObserver.observe(dashboardPreview);
    });
  });
}

const billingButtons = [...document.querySelectorAll(".billing-toggle-btn")];
const planCards = document.querySelectorAll(".plan-tier");
const pricingGrid = document.querySelector(".pricing-grid");

function selectBillingPeriod(selectedButton) {
  billingButtons.forEach((button) => {
    const selected = button === selectedButton;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });

  planCards.forEach((card) => {
    card.hidden = card.dataset.tier !== selectedButton.dataset.period;
  });
}

billingButtons.forEach((button) => {
  button.addEventListener("click", () => {
    if (button.getAttribute("aria-pressed") === "true") return;
    pricingGrid.classList.add("billing-switched");
    selectBillingPeriod(button);
  });
});
selectBillingPeriod(billingButtons[0]);

const checkoutDialog = document.getElementById("checkout-dialog");
const checkoutCurrency = document.getElementById("checkout-currency");
const checkoutCoins = checkoutDialog.querySelectorAll('input[name="checkout-coin"]');
const checkoutAddress = document.getElementById("checkout-address");
const checkoutCopy = document.getElementById("checkout-copy");

function promptLoginForCheckout(plan) {
  pendingCheckoutPlan = plan;
  selectAuth("login");
  authMessage.textContent = "Log in or create an account to purchase a plan.";
  authMessage.hidden = false;
  authDialog.showModal();
  authUsername.focus();
}

function selectCheckoutCoin(coin) {
  checkoutCurrency.textContent = coin;
  checkoutAddress.textContent = checkoutAddresses?.[coin] || "";
  checkoutCopy.textContent = "Copy";
}

async function openCheckout(plan) {
  await sessionReady;
  if (!activeAccount) {
    promptLoginForCheckout(plan);
    return;
  }

  let addresses;
  if (useLocalAccountStore) {
    addresses = FALLBACK_CHECKOUT_ADDRESSES;
  } else {
    try {
      const response = await fetch("/api/checkout");
      if (!response.headers.get("Content-Type")?.includes("application/json")) {
        useLocalAccountStore = true;
        addresses = FALLBACK_CHECKOUT_ADDRESSES;
      } else {
        const result = await response.json();
        if (response.status === 401) {
          showAccount(null);
          promptLoginForCheckout(plan);
          return;
        }
        if (!response.ok) throw new Error(result.error);
        addresses = result.addresses;
      }
    } catch (error) {
      if (error instanceof TypeError) {
        useLocalAccountStore = true;
        addresses = FALLBACK_CHECKOUT_ADDRESSES;
      } else {
        promptLoginForCheckout(plan);
        authMessage.textContent = error.message;
        authMessage.hidden = false;
        return;
      }
    }
  }

  checkoutAddresses = addresses;
  document.getElementById("checkout-plan").textContent = plan.querySelector(".plan-name").textContent;
  document.getElementById("checkout-price").textContent = plan.querySelector(".plan-price strong").textContent;
  document.getElementById("checkout-period").textContent =
    plan.dataset.tier === "monthly" ? "Billed monthly" : "One-time payment";
  checkoutCoins[0].checked = true;
  selectCheckoutCoin(checkoutCoins[0].value);
  checkoutDialog.showModal();
}

planCards.forEach((plan) => {
  plan.querySelector(".btn-checkout").addEventListener("click", () => {
    openCheckout(plan);
  });
});

checkoutDialog.addEventListener("close", () => {
  checkoutAddress.textContent = "";
});

checkoutCoins.forEach((coin) => {
  coin.addEventListener("change", () => {
    selectCheckoutCoin(coin.value);
  });
});

checkoutCopy.addEventListener("click", async () => {
  const address = checkoutAddress.textContent;
  let label = "Copy manually";
  try {
    await navigator.clipboard.writeText(address);
    label = "Copied";
  } catch {
    // The example address is still selectable when clipboard access is blocked.
  }
  if (checkoutDialog.open && checkoutAddress.textContent === address) checkoutCopy.textContent = label;
});

