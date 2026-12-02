/**
 * Mumbai CMS API client
 *
 * Configure once after deploying the Apps Script web app:
 *   window.MUMBAI_CMS_API_URL = "https://script.google.com/macros/s/DEPLOYMENT_ID/exec";
 *
 * This module deliberately contains no credentials, tokens, or deployment URL.
 * The Apps Script endpoint must implement the actions listed below and must be
 * verified for cross-origin browser access from the GitHub Pages origin.
 */

const DEFAULT_TIMEOUT_MS = 20000;

let apiBaseUrl = (typeof window !== "undefined" && window.MUMBAI_CMS_API_URL) || "";

export function configureApi(url) {
  if (typeof url !== "string" || !/^https:\/\//i.test(url.trim())) {
    throw new Error("Configure a valid HTTPS Apps Script Web App URL.");
  }
  apiBaseUrl = url.trim().replace(/\/$/, "");
}

export function getApiBaseUrl() {
  return apiBaseUrl;
}

function requireBaseUrl() {
  if (!apiBaseUrl) {
    throw new Error(
      "The CMS API is not configured. Set window.MUMBAI_CMS_API_URL to the deployed Apps Script Web App URL."
    );
  }
  return apiBaseUrl;
}

/**
 * Uses a URL-encoded request body to avoid a JSON CORS preflight.
 * The server response still needs valid CORS permission for the GitHub Pages
 * origin; Apps Script deployment behavior must be tested in the target browser.
 */
async function request(action, payload = {}, options = {}) {
  const endpoint = requireBaseUrl();
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs || DEFAULT_TIMEOUT_MS
  );

  const body = new URLSearchParams({
    action,
    payload: JSON.stringify(payload || {})
  });

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      body,
      redirect: "follow",
      credentials: "omit",
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`CMS API request failed (HTTP ${response.status}).`);
    }

    const result = await response.json();
    if (!result || result.ok !== true) {
      throw new Error(result?.error || "The CMS API returned an unexpected response.");
    }
    return result.data;
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("The CMS API request timed out. Please try again.");
    }
    if (error instanceof TypeError) {
      throw new Error(
        "The CMS API could not be reached. Check the deployment URL and browser CORS access for this GitHub Pages site."
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/** Authenticate a user; the server should return a short-lived session token. */
export function login(username, password) {
  if (!username || !password) {
    return Promise.reject(new Error("Enter both username and password."));
  }
  return request("login", { username: String(username).trim(), password: String(password) });
}

export function logout(sessionToken) {
  return request("logout", { sessionToken });
}

export function getSession(sessionToken) {
  return request("getSession", { sessionToken });
}

export function registerCustomer(sessionToken, customer) {
  return request("registerCustomer", { sessionToken, customer });
}

export function getTodayTasks(sessionToken, date) {
  return request("getTodayTasks", { sessionToken, date });
}

export function completeTask(sessionToken, taskId, outcome, notes = "") {
  return request("completeTask", { sessionToken, taskId, outcome, notes });
}

export function rescheduleVisit(sessionToken, customerId, visitDate) {
  return request("rescheduleVisit", { sessionToken, customerId, visitDate });
}

export default {
  configureApi,
  getApiBaseUrl,
  login,
  logout,
  getSession,
  registerCustomer,
  getTodayTasks,
  completeTask,
  rescheduleVisit
};
