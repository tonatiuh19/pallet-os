import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api, readApiError, type ApiFailure } from "@/lib/api";

export type SessionUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  avatarUrl?: string | null;
  preferredLanguage?: "en" | "es";
  superAdmin: boolean;
  role: "owner" | "admin" | "warehouse" | "sales";
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  /** Set only for a throwaway demo desk. */
  demo?: { expiresAt: string } | null;
};

type AuthState = {
  user: SessionUser | null;
  status: "unknown" | "loading" | "ready";
  requesting: boolean;
  verifying: boolean;
  startingDemo?: boolean;
  error: string | null;
};

const initialState: AuthState = {
  user: null,
  status: "unknown",
  requesting: false,
  verifying: false,
  error: null,
};

export const requestOtp = createAsyncThunk("auth/requestOtp", async (email: string, { rejectWithValue }) => {
  try {
    await api.post("/auth/request-otp", { email });
    return email;
  } catch (error) {
    return rejectWithValue(readApiError(error));
  }
});

export const verifyOtp = createAsyncThunk(
  "auth/verifyOtp",
  async (input: { email: string; code: string }, { rejectWithValue }) => {
    try {
      const { data } = await api.post<{ user: SessionUser }>("/auth/verify-otp", input);
      return data.user;
    } catch (error) {
      return rejectWithValue(readApiError(error));
    }
  },
);

export const startDemo = createAsyncThunk("auth/demo", async (language: "en" | "es", { rejectWithValue }) => {
  try {
    const { data } = await api.post<{ user: SessionUser }>("/auth/demo", { language });
    return data.user;
  } catch (error) {
    return rejectWithValue(readApiError(error));
  }
});

function httpStatus(error: unknown) {
  if (typeof error !== "object" || !error || !("response" in error)) return undefined;
  const status = (error as { response?: { status?: number } }).response?.status;
  return typeof status === "number" ? status : undefined;
}

export const fetchMe = createAsyncThunk("auth/me", async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.get<{ user: SessionUser }>("/auth/me");
    return data.user;
  } catch (error) {
    return rejectWithValue({ ...readApiError(error), status: httpStatus(error) });
  }
});

export const removeAvatar = createAsyncThunk("auth/removeAvatar", async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.delete<{ user: SessionUser }>("/me/avatar");
    return data.user;
  } catch (error) {
    return rejectWithValue(readApiError(error));
  }
});

export const logout = createAsyncThunk("auth/logout", async () => {
  await api.post("/auth/logout");
});

export const updateProfile = createAsyncThunk(
  "auth/profile",
  async (body: { firstName: string; lastName: string; phone: string; preferredLanguage: "en" | "es" }, { rejectWithValue }) => {
    try {
      const { data } = await api.patch<{ user: SessionUser }>("/me", body);
      return data.user;
    } catch (error) {
      return rejectWithValue(readApiError(error));
    }
  },
);

export const updateLanguage = createAsyncThunk("auth/language", async (preferredLanguage: "en" | "es", { rejectWithValue }) => {
  try {
    const { data } = await api.patch<{ user: SessionUser }>("/me", { preferredLanguage });
    return data.user;
  } catch (error) {
    return rejectWithValue(readApiError(error));
  }
});

export const uploadAvatar = createAsyncThunk("auth/avatar", async (image: string, { rejectWithValue }) => {
  try {
    const { data } = await api.post<{ user: SessionUser }>("/me/avatar", { image });
    return data.user;
  } catch (error) {
    return rejectWithValue(readApiError(error));
  }
});

function failure(payload: unknown) {
  return (payload as ApiFailure | undefined)?.error || "errors.server";
}

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    clearAuthError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(requestOtp.pending, (state) => {
        state.requesting = true;
        state.error = null;
      })
      .addCase(requestOtp.fulfilled, (state) => {
        state.requesting = false;
      })
      .addCase(requestOtp.rejected, (state, action) => {
        state.requesting = false;
        state.error = failure(action.payload);
      })
      .addCase(verifyOtp.pending, (state) => {
        state.verifying = true;
        state.error = null;
      })
      .addCase(verifyOtp.fulfilled, (state, action) => {
        state.verifying = false;
        state.user = action.payload;
        state.status = "ready";
      })
      .addCase(verifyOtp.rejected, (state, action) => {
        state.verifying = false;
        state.error = failure(action.payload);
      })
      .addCase(startDemo.pending, (state) => {
        state.startingDemo = true;
        state.error = null;
      })
      .addCase(startDemo.fulfilled, (state, action) => {
        state.startingDemo = false;
        state.user = action.payload;
        state.status = "ready";
      })
      .addCase(startDemo.rejected, (state, action) => {
        state.startingDemo = false;
        state.error = failure(action.payload);
      })
      .addCase(fetchMe.pending, (state) => {
        state.status = state.user ? "ready" : "loading";
      })
      .addCase(fetchMe.fulfilled, (state, action) => {
        state.user = action.payload;
        state.status = "ready";
      })
      .addCase(fetchMe.rejected, (state, action) => {
        const status = (action.payload as { status?: number } | undefined)?.status;
        if (status === 401 || status === 403 || !state.user) state.user = null;
        state.status = "ready";
      })
      .addCase(logout.fulfilled, (state) => {
        state.user = null;
        state.status = "ready";
      })
      .addCase(updateProfile.fulfilled, (state, action) => {
        state.user = action.payload;
      })
      .addCase(uploadAvatar.fulfilled, (state, action) => {
        state.user = action.payload;
      })
      .addCase(removeAvatar.fulfilled, (state, action) => {
        state.user = action.payload;
      })
      .addCase(updateLanguage.fulfilled, (state, action) => {
        state.user = action.payload;
      });
  },
});

export const { clearAuthError } = authSlice.actions;
export default authSlice.reducer;
