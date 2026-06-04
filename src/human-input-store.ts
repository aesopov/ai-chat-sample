import { useSyncExternalStore } from "react";

export type HumanQuestion = {
  id: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  multiline?: boolean;
  defaultValue?: string;
};

export type HumanQuestionnaire = {
  kind: "questionnaire";
  title: string;
  description?: string;
  submitLabel?: string;
  questions: HumanQuestion[];
};

type PendingHumanInput = {
  request: unknown;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
};

const pendingHumanInput = new Map<string, PendingHumanInput>();
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

export function requestHumanInput(
  toolCallId: string,
  request: unknown,
  abortSignal?: AbortSignal,
): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    const previous = pendingHumanInput.get(toolCallId);
    if (previous) {
      previous.reject(new Error("Human input request was replaced."));
    }

    const pending: PendingHumanInput = { request, resolve, reject };
    pendingHumanInput.set(toolCallId, pending);
    emitChange();

    const handleAbort = () => {
      const current = pendingHumanInput.get(toolCallId);
      if (!current) return;
      pendingHumanInput.delete(toolCallId);
      current.reject(new Error("Tool execution aborted"));
      emitChange();
    };

    if (abortSignal?.aborted) {
      handleAbort();
      return;
    }

    abortSignal?.addEventListener("abort", handleAbort, { once: true });
  });
}

export function resolveHumanInput(toolCallId: string, value: unknown): boolean {
  const pending = pendingHumanInput.get(toolCallId);
  if (!pending) return false;

  pendingHumanInput.delete(toolCallId);
  pending.resolve(value);
  emitChange();
  return true;
}

export function useHumanInput(toolCallId: string): unknown {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => pendingHumanInput.get(toolCallId)?.request,
    () => pendingHumanInput.get(toolCallId)?.request,
  );
}