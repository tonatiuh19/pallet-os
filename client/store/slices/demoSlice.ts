import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api, readApiError } from "@/lib/api";

export type DemoEvent = {
  id: string;
  kind: "order" | "paid" | "picked_up" | "delivered" | "message" | "shipment" | "lead";
  name: string;
  ref: string | null;
  pallets: number | null;
  amountCents: number | null;
  invoiceNumber: number | null;
  at: string;
};

type DemoState = {
  events: DemoEvent[];
  /** Goes up once per event. Pages watch it to refetch without a skeleton. */
  tick: number;
  paused: boolean;
  pulsing: boolean;
  /** The script is over, or the desk expired. */
  finished: boolean;
};

const initialState: DemoState = { events: [], tick: 0, paused: false, pulsing: false, finished: false };

export const demoPulse = createAsyncThunk("demo/pulse", async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.post<{ event: DemoEvent | null }>("/demo/pulse");
    return data.event;
  } catch (error) {
    return rejectWithValue(readApiError(error));
  }
});

const demoSlice = createSlice({
  name: "demo",
  initialState,
  reducers: {
    toggleDemo(state) {
      state.paused = !state.paused;
    },
    resetDemo() {
      return initialState;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(demoPulse.pending, (state) => {
        state.pulsing = true;
      })
      .addCase(demoPulse.fulfilled, (state, action) => {
        state.pulsing = false;
        if (!action.payload) {
          state.finished = true;
          return;
        }
        state.events = [action.payload, ...state.events].slice(0, 30);
        state.tick += 1;
      })
      .addCase(demoPulse.rejected, (state) => {
        state.pulsing = false;
      });
  },
});

export const { toggleDemo, resetDemo } = demoSlice.actions;
export default demoSlice.reducer;
