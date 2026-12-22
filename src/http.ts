import { USER_AGENT, type HttpClient, type HttpResponse } from "./types";

export function tradeHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    Accept: "application/json",
    "User-Agent": USER_AGENT,
    "X-Requested-With": "XMLHttpRequest",
    ...extra,
  };
}

export function fetchClient(): HttpClient {
  return {
    async request(url, init): Promise<HttpResponse> {
      const response = await fetch(url, {
        method: init?.method ?? "GET",
        headers: init?.headers,
        body: init?.body,
        signal: init?.signal,
      });
      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });
      return { status: response.status, headers, body: await response.text() };
    },
  };
}
