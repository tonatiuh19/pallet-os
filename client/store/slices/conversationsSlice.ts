import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { latestOnly } from "@/store/latestOnly";
import { api, readApiError, type ApiFailure } from "@/lib/api";
import type { PageInfo } from "@/store/slices/opsSlice";

export type DeskThread = {
  id: number;
  channel: string;
  contactName: string;
  contactHandle: string | null;
  contactPhone: string | null;
  customerId: string | null;
  customerName: string | null;
  contactId: string | null;
  assignedUserId: string | null;
  status: string;
  unreadCount: number;
  lastBody: string;
  lastMessageAt: string;
};

export type DeskMessage = {
  id: number;
  direction: string;
  kind: string;
  body: string;
  mediaUrl: string | null;
  mediaName: string | null;
  deliveryStatus: string;
  createdAt: string;
};

export type AddressContact = {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  preferredLanguage: string;
  notes: string | null;
  convertedCustomerId: string | null;
};

export type MessageTemplate = {
  id: string;
  title: string;
  category: string;
  bodyEn: string;
  bodyEs: string | null;
  active: boolean;
  useCount: number;
};

export type PhoneSettings = {
  forwardingEnabled: boolean;
  forwardingPhone: string;
  voicemailEnabled: boolean;
  voicemailGreeting: string;
  softphoneAvailable: boolean;
};

type DeskState = {
  threads: DeskThread[];
  page: PageInfo;
  unread: number;
  lineConfigured: boolean;
  voiceConfigured: boolean;
  thread: DeskThread | null;
  messages: DeskMessage[];
  contacts: AddressContact[];
  contactsPage: PageInfo;
  templates: MessageTemplate[];
  templatesPage: PageInfo;
  blocked: { id: string; phone: string; reason: string | null }[];
  phone: PhoneSettings | null;
  seen: Record<string, boolean>;
  latest?: Record<string, string>;
  error: string | null;
  detail: Record<string, unknown> | null;
  saving: boolean;
};

const emptyPage: PageInfo = { page: 1, limit: 25, total: 0, totalPages: 1 };

const initialState: DeskState = {
  threads: [],
  page: emptyPage,
  unread: 0,
  lineConfigured: false,
  voiceConfigured: false,
  thread: null,
  messages: [],
  contacts: [],
  contactsPage: emptyPage,
  templates: [],
  templatesPage: emptyPage,
  blocked: [],
  phone: null,
  seen: {},
  error: null,
  detail: null,
  saving: false,
};

function fail(error: unknown, rejectWithValue: (value: ApiFailure) => unknown) {
  return rejectWithValue(readApiError(error));
}

export const fetchUnread = createAsyncThunk("desk/unread", async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/conversations/unread");
    return Number(data.unread || 0);
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchConversations = createAsyncThunk("desk/conversations", async (query: { q?: string; page?: number; view?: string } | undefined, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/conversations", { params: { q: query?.q || undefined, page: query?.page || 1, limit: 25, view: query?.view || "open", sort: "updated" } });
    return data as { threads: DeskThread[]; page: PageInfo; unread: number; lineConfigured: boolean; voiceConfigured: boolean };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchConversation = createAsyncThunk("desk/thread", async (id: number, { rejectWithValue }) => {
  try {
    const { data } = await api.get(`/conversations/${id}`);
    return data as { thread: DeskThread; messages: DeskMessage[] };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const createConversation = createAsyncThunk("desk/createConversation", async (body: Record<string, unknown>, { rejectWithValue }) => {
  try {
    const { data } = await api.post("/conversations", body);
    return data as { id: number };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const sendConversation = createAsyncThunk("desk/send", async (body: { id: number; body: string; kind?: string; templateId?: string; image?: string }, { rejectWithValue }) => {
  try {
    const { data } = await api.post(`/conversations/${body.id}/messages`, body);
    return data as { deliveryStatus: string };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const patchConversation = createAsyncThunk("desk/patchConversation", async (body: { id: number; customerId?: string | null; contactId?: string | null; assignedUserId?: string | null; status?: string }, { rejectWithValue }) => {
  try {
    await api.patch(`/conversations/${body.id}`, body);
    return body;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const convertConversation = createAsyncThunk("desk/convertConversation", async (id: number, { rejectWithValue }) => {
  try {
    const { data } = await api.post(`/conversations/${id}/convert`);
    return data.customer as { id: string };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const placeCall = createAsyncThunk("desk/call", async (body: { phone: string; threadId?: number }, { rejectWithValue }) => {
  try {
    const { data } = await api.post("/phone/calls", body);
    return data as { threadId: number; deliveryStatus: string; token: string | null };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchContacts = createAsyncThunk("desk/contacts", async (query: { q?: string; page?: number; sort?: string; dir?: "asc" | "desc" } | undefined, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/contacts", { params: { q: query?.q || undefined, page: query?.page || 1, limit: 25, sort: query?.sort || "name", dir: query?.dir || "asc" } });
    return data as { contacts: AddressContact[]; page: PageInfo };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const saveContact = createAsyncThunk("desk/saveContact", async (body: Record<string, unknown>, { rejectWithValue }) => {
  try {
    const id = body.id ? String(body.id) : "";
    const { data } = id ? await api.patch(`/contacts/${id}`, body) : await api.post("/contacts", body);
    return data.contact as AddressContact;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const deleteContact = createAsyncThunk("desk/deleteContact", async (id: string, { rejectWithValue }) => {
  try {
    await api.delete(`/contacts/${id}`);
    return id;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const convertContact = createAsyncThunk("desk/convertContact", async (id: string, { rejectWithValue }) => {
  try {
    const { data } = await api.post(`/contacts/${id}/convert`);
    return { id, customerId: String(data.customer.id) };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchTemplates = createAsyncThunk("desk/templates", async (query: { q?: string; page?: number; status?: string; active?: string; sort?: string; dir?: "asc" | "desc" } | undefined, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/templates", { params: { q: query?.q || undefined, page: query?.page || 1, limit: 25, sort: query?.sort || "title", dir: query?.dir || "asc", status: query?.status || undefined, active: query?.active } });
    return data as { templates: MessageTemplate[]; page: PageInfo };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const saveTemplate = createAsyncThunk("desk/saveTemplate", async (body: Record<string, unknown>, { rejectWithValue }) => {
  try {
    const id = body.id ? String(body.id) : "";
    const { data } = id ? await api.patch(`/templates/${id}`, body) : await api.post("/templates", body);
    return data.template as MessageTemplate;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const deleteTemplate = createAsyncThunk("desk/deleteTemplate", async (id: string, { rejectWithValue }) => {
  try {
    await api.delete(`/templates/${id}`);
    return id;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchPhone = createAsyncThunk("desk/phone", async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/phone");
    return data as { lineConfigured: boolean; voiceConfigured: boolean; settings: PhoneSettings };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const savePhone = createAsyncThunk("desk/savePhone", async (body: Partial<PhoneSettings>, { rejectWithValue }) => {
  try {
    const { data } = await api.patch("/phone", body);
    return data as { lineConfigured: boolean; voiceConfigured: boolean; settings: PhoneSettings };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchBlocked = createAsyncThunk("desk/blocked", async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/blocked-numbers");
    return data.numbers as { id: string; phone: string; reason: string | null }[];
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const blockNumber = createAsyncThunk("desk/block", async (body: { phone: string; reason?: string }, { rejectWithValue }) => {
  try {
    await api.post("/blocked-numbers", body);
    return body.phone;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const unblockNumber = createAsyncThunk("desk/unblock", async (id: string, { rejectWithValue }) => {
  try {
    await api.delete(`/blocked-numbers/${id}`);
    return id;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

const READ = new Set(["conversations", "thread", "contacts", "templates", "phone", "blocked", "unread"]);

const conversationsSlice = createSlice({
  name: "desk",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchUnread.fulfilled, (state, action: { payload: any }) => {
        state.unread = action.payload;
      })
      .addCase(fetchConversations.fulfilled, (state, action: { payload: any }) => {
        state.threads = action.payload.threads;
        state.page = action.payload.page;
        state.unread = action.payload.unread;
        state.lineConfigured = action.payload.lineConfigured;
        state.voiceConfigured = action.payload.voiceConfigured;
      })
      .addCase(fetchConversation.fulfilled, (state, action: { payload: any }) => {
        const previous = state.threads.find((row) => row.id === action.payload.thread.id) ?? (state.thread?.id === action.payload.thread.id ? state.thread : null);
        const cleared = Math.max(0, Number(previous?.unreadCount || 0) - Number(action.payload.thread.unreadCount || 0));
        state.unread = Math.max(0, state.unread - cleared);
        state.thread = action.payload.thread;
        state.messages = action.payload.messages;
        state.threads = state.threads.map((row) => (row.id === action.payload.thread.id ? { ...action.payload.thread, lastBody: action.payload.messages[action.payload.messages.length - 1]?.body || row.lastBody } : row));
      })
      .addCase(fetchContacts.fulfilled, (state, action: { payload: any }) => {
        state.contacts = action.payload.contacts;
        state.contactsPage = action.payload.page;
      })
      .addCase(fetchTemplates.fulfilled, (state, action: { payload: any }) => {
        state.templates = action.payload.templates;
        state.templatesPage = action.payload.page;
      })
      .addCase(fetchPhone.fulfilled, (state, action: { payload: any }) => {
        state.phone = action.payload.settings;
        state.lineConfigured = action.payload.lineConfigured;
        state.voiceConfigured = action.payload.voiceConfigured;
      })
      .addCase(savePhone.fulfilled, (state, action: { payload: any }) => {
        state.phone = action.payload.settings;
        state.lineConfigured = action.payload.lineConfigured;
        state.voiceConfigured = action.payload.voiceConfigured;
        state.saving = false;
      })
      .addCase(fetchBlocked.fulfilled, (state, action: { payload: any }) => {
        state.blocked = action.payload;
      })
      .addCase(deleteContact.fulfilled, (state, action) => {
        state.contacts = state.contacts.filter((row) => row.id !== action.payload);
      })
      .addCase(deleteTemplate.fulfilled, (state, action) => {
        state.templates = state.templates.filter((row) => row.id !== action.payload);
      })
      .addMatcher(
        (action) => action.type.startsWith("desk/") && action.type.endsWith("/pending"),
        (state, action) => {
          const key = action.type.split("/")[1];
          if (!READ.has(key)) {
            state.saving = true;
            // Only mutations clear errors; a list load must not hide a save error.
            state.error = null;
            state.detail = null;
          }
        },
      )
      .addMatcher(
        (action) => action.type.startsWith("desk/") && action.type.endsWith("/fulfilled"),
        (state, action) => {
          const key = action.type.split("/")[1];
          if (READ.has(key)) state.seen[key] = true;
          else state.saving = false;
        },
      )
      .addMatcher(
        (action) => action.type.startsWith("desk/") && action.type.endsWith("/rejected"),
        (state, action: { type: string; payload?: ApiFailure }) => {
          const key = action.type.split("/")[1];
          if (READ.has(key)) state.seen[key] = true;
          else state.saving = false;
          state.error = action.payload?.error || "errors.server";
          state.detail = action.payload?.detail || null;
        },
      );
  },
});

function readKey(action: { type: string }) {
  const [slice, key] = action.type.split("/");
  return slice === "desk" && READ.has(key) ? key : null;
}

export default latestOnly(conversationsSlice.reducer, readKey);
