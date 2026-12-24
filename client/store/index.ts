import { configureStore } from "@reduxjs/toolkit";
import authReducer from "./slices/authSlice";
import conversationsReducer from "./slices/conversationsSlice";
import opsReducer from "./slices/opsSlice";

export const store = configureStore({
  reducer: {
    auth: authReducer,
    ops: opsReducer,
    desk: conversationsReducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
