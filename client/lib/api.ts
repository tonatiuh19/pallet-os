import axios from "axios";
import i18n from "@/i18n";

export const api = axios.create({
  baseURL: "/api",
  headers: { "Content-Type": "application/json" },
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  config.headers.set("Accept-Language", lang);
  return config;
});

export type ApiFailure = { error: string; detail?: Record<string, unknown> };

export function readApiError(error: unknown): ApiFailure {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as ApiFailure | undefined;
    return { error: data?.error || "errors.server", detail: data?.detail };
  }
  return { error: "errors.server" };
}
