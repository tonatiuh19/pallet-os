import { combineReducers, configureStore, type UnknownAction } from "@reduxjs/toolkit";
import authReducer from "./slices/authSlice";
import conversationsReducer from "./slices/conversationsSlice";
import demoReducer from "./slices/demoSlice";
import opsReducer from "./slices/opsSlice";

const reducer = combineReducers({
  auth: authReducer,
  ops: opsReducer,
  desk: conversationsReducer,
  demo: demoReducer,
});

/** A different session means different company data: never carry rows from one into the next. */
const SESSION_CHANGES = new Set(["auth/logout/fulfilled", "auth/verifyOtp/fulfilled", "auth/demo/fulfilled"]);

export const rootReducer = (state: ReturnType<typeof reducer> | undefined, action: UnknownAction) =>
  reducer(state && SESSION_CHANGES.has(action.type) ? ({ auth: state.auth } as typeof state) : state, action);

export const store = configureStore({ reducer: rootReducer });

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
