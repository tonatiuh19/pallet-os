import type { Reducer, UnknownAction } from "@reduxjs/toolkit";

type Tracked = { latest?: Record<string, string> };

/**
 * Responses can land out of order. For each read, only the newest request may write its result,
 * so an older search, filter or refresh never replaces a newer one. A read that started before
 * the session changed is dropped too, because the state that remembered it is gone.
 */
export function latestOnly<S extends Tracked>(reducer: Reducer<S>, readKey: (action: UnknownAction) => string | null): Reducer<S> {
  return (state, action) => {
    const key = readKey(action);
    const id = (action as { meta?: { requestId?: string } }).meta?.requestId;
    if (!state || !key || !id) return reducer(state, action);
    if (action.type.endsWith("/pending")) {
      return reducer({ ...state, latest: { ...state.latest, [key]: id } }, action);
    }
    return state.latest?.[key] === id ? reducer(state, action) : state;
  };
}
