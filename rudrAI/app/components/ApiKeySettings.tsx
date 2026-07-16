"use client";

import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "rudra.apiKeys";
const API_KEYS_EVENT = "rudra:apiKeysChanged";

type ProviderConfig = {
  id: string;
  label: string;
  storageKey: string;
  icon: string;
  type: "key" | "url";
  defaultValue?: string;
  placeholder?: string;
};

const PROVIDERS: ProviderConfig[] = [
  {
    id: "openai",
    label: "OpenAI",
    storageKey: "OPENAI_API_KEY",
    icon: "smart_toy",
    type: "key",
    placeholder: "sk-…",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    storageKey: "ANTHROPIC_API_KEY",
    icon: "psychology",
    type: "key",
    placeholder: "sk-ant-…",
  },
  {
    id: "google",
    label: "Google Gemini",
    storageKey: "GEMINI_API_KEY",
    icon: "auto_awesome",
    type: "key",
    placeholder: "AIza…",
  },
  {
    id: "groq",
    label: "Groq",
    storageKey: "GROQ_API_KEY",
    icon: "bolt",
    type: "key",
    placeholder: "gsk_…",
  },
  {
    id: "ollama",
    label: "Ollama",
    storageKey: "OLLAMA_BASE_URL",
    icon: "computer",
    type: "url",
    defaultValue: "http://localhost:11434/v1",
    placeholder: "http://localhost:11434/v1",
  },
];

function readStoredKeys(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const stored = JSON.parse(raw) as Record<string, string>;
    const out: Record<string, string> = {};
    for (const p of PROVIDERS) {
      const value = stored[p.storageKey];
      if (value) out[p.id] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function writeStoredKeys(keys: Record<string, string>) {
  const stored: Record<string, string> = {};
  for (const p of PROVIDERS) {
    const value = keys[p.id]?.trim();
    if (value) stored[p.storageKey] = value;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  window.dispatchEvent(new Event(API_KEYS_EVENT));
}

export function maskKey(value: string): string {
  if (!value) return "";
  if (value.length <= 4) return "••••";
  return value.slice(0, 4) + "•".repeat(Math.min(value.length - 4, 12));
}

export function useApiKeys() {
  const [apiKeys, setApiKeys] = useState<Record<string, string>>(readStoredKeys);

  const refresh = useCallback(() => {
    setApiKeys(readStoredKeys());
  }, []);

  useEffect(() => {
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(API_KEYS_EVENT, refresh);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(API_KEYS_EVENT, refresh);
    };
  }, [refresh]);

  const setApiKey = useCallback((provider: string, key: string) => {
    const next = { ...readStoredKeys(), [provider]: key.trim() };
    if (!key.trim()) delete next[provider];
    writeStoredKeys(next);
    setApiKeys(next);
  }, []);

  const clearApiKey = useCallback((provider: string) => {
    const next = { ...readStoredKeys() };
    delete next[provider];
    writeStoredKeys(next);
    setApiKeys(next);
  }, []);

  const hasKey = useCallback(
    (provider: string) => {
      const value = apiKeys[provider]?.trim();
      return !!value;
    },
    [apiKeys],
  );

  return { apiKeys, setApiKey, clearApiKey, hasKey };
}

function ProviderRow({
  provider,
  value,
  onSave,
  onClear,
}: {
  provider: ProviderConfig;
  value: string;
  onSave: (key: string) => void;
  onClear: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const hasValue = !!value.trim();
  const isUrl = provider.type === "url";

  function startEdit() {
    setDraft(value || provider.defaultValue || "");
    setEditing(true);
  }

  function save() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSave(trimmed);
    setEditing(false);
    setDraft("");
  }

  function clear() {
    onClear();
    setEditing(false);
    setDraft("");
  }

  return (
    <div className="rounded-xl border border-outline-variant bg-surface-container">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span
          className={`material-symbols-outlined !text-[18px] ${
            hasValue ? "text-green-500" : "text-on-surface-variant opacity-40"
          }`}
        >
          {hasValue ? "check_circle" : "radio_button_unchecked"}
        </span>
        <span className="material-symbols-outlined !text-[18px] text-primary">
          {provider.icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-label-sm font-semibold text-on-surface">
              {provider.label}
            </span>
            {hasValue && !editing && (
              <span className="rounded bg-surface-container-highest px-1.5 py-0.5 font-code-base text-[10px] text-on-surface-variant">
                {maskKey(value)}
              </span>
            )}
          </div>
          <p className="text-[10px] text-on-surface-variant">
            {isUrl
              ? hasValue
                ? "Base URL configured"
                : "Local Ollama endpoint"
              : hasValue
                ? "API key configured"
                : "No API key set"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {hasValue && !editing && (
            <button
              onClick={clear}
              className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container-high hover:text-error"
              title={isUrl ? "Clear base URL" : "Clear API key"}
            >
              <span className="material-symbols-outlined !text-[18px]">
                delete
              </span>
            </button>
          )}
          <button
            onClick={() => (editing ? setEditing(false) : startEdit())}
            className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container-high"
            title={editing ? "Cancel" : isUrl ? "Edit base URL" : "Edit API key"}
          >
            <span className="material-symbols-outlined !text-[18px]">
              {editing ? "close" : hasValue ? "edit" : "add"}
            </span>
          </button>
        </div>
      </div>

      {editing && (
        <div className="border-t border-outline-variant px-3 py-3">
          <label className="mb-1.5 block text-label-sm text-on-surface-variant">
            {isUrl ? "Base URL" : "API Key"}
          </label>
          <div className="flex items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 focus-within:border-primary-container">
            <span className="material-symbols-outlined !text-[18px] text-on-surface-variant">
              {isUrl ? "link" : "key"}
            </span>
            <input
              type={isUrl ? "url" : "password"}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={provider.placeholder}
              className="w-full bg-transparent py-2 text-sm text-on-surface outline-none placeholder:text-on-surface-variant/60"
              onKeyDown={(e) => {
                if (e.key === "Enter") save();
                if (e.key === "Escape") setEditing(false);
              }}
              autoFocus
            />
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <button
              onClick={() => setEditing(false)}
              className="rounded-lg px-3 py-1.5 text-label-sm text-on-surface-variant hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              onClick={save}
              disabled={!draft.trim()}
              className="rounded-lg bg-primary px-3 py-1.5 text-label-sm font-semibold text-on-primary transition-transform active:scale-95 disabled:opacity-40"
            >
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function SettingsContent({ onClose }: { onClose?: () => void }) {
  const { apiKeys, setApiKey, clearApiKey } = useApiKeys();
  const configuredCount = PROVIDERS.filter((p) => apiKeys[p.id]?.trim()).length;

  return (
    <>
      <header className="flex items-center justify-between border-b border-outline-variant px-5 py-4">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined !text-[20px] text-primary">
            vpn_key
          </span>
          <div>
            <h2 className="text-body-base font-semibold text-on-surface">
              Bring Your Own Key
            </h2>
            <p className="text-[11px] text-on-surface-variant">
              Use your own provider credentials for AI requests
            </p>
          </div>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container-high"
          >
            <span className="material-symbols-outlined !text-[20px]">close</span>
          </button>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mb-4 rounded-xl border border-outline-variant bg-primary-container/30 px-3 py-2.5">
          <div className="flex gap-2">
            <span className="material-symbols-outlined !text-[16px] shrink-0 text-primary">
              info
            </span>
            <p className="text-[11px] leading-relaxed text-on-surface-variant">
              Keys are stored locally in your browser and never sent to our
              servers. They are sent directly to the provider&apos;s API.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          {PROVIDERS.map((p) => (
            <ProviderRow
              key={p.id}
              provider={p}
              value={apiKeys[p.id] ?? ""}
              onSave={(key) => setApiKey(p.id, key)}
              onClear={() => clearApiKey(p.id)}
            />
          ))}
        </div>
      </div>

      <footer className="flex items-center justify-between border-t border-outline-variant px-5 py-3">
        <span className="text-[11px] text-on-surface-variant">
          {configuredCount} of {PROVIDERS.length} configured
        </span>
        {onClose && (
          <button
            onClick={onClose}
            className="rounded-lg bg-primary px-4 py-1.5 text-label-sm font-semibold text-on-primary transition-transform active:scale-95"
          >
            Done
          </button>
        )}
      </footer>
    </>
  );
}

export function ApiKeySettings({ onClose }: { onClose?: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const { hasKey } = useApiKeys();
  const configuredCount = PROVIDERS.filter((p) => hasKey(p.id)).length;

  if (onClose) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-black/50" onClick={onClose} />
        <div className="relative flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-low shadow-2xl">
          <SettingsContent onClose={onClose} />
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-outline-variant bg-surface-container-low">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <span className="material-symbols-outlined !text-[20px] text-primary">
          vpn_key
        </span>
        <div className="min-w-0 flex-1">
          <span className="text-label-sm font-semibold text-on-surface">
            Bring Your Own Key
          </span>
          <p className="text-[10px] text-on-surface-variant">
            {configuredCount > 0
              ? `${configuredCount} provider${configuredCount === 1 ? "" : "s"} configured`
              : "Add your own API keys"}
          </p>
        </div>
        <span className="material-symbols-outlined !text-[20px] text-on-surface-variant">
          {expanded ? "expand_less" : "expand_more"}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-outline-variant">
          <SettingsContent />
        </div>
      )}
    </div>
  );
}
