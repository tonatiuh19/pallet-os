import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { latestOnly } from "@/store/latestOnly";
import { api, readApiError, type ApiFailure } from "@/lib/api";

export type StockProduct = {
  sku: string;
  name: string;
  sizeLabel: string;
  invoiceLabel: string;
  bottlesPerCase: number;
  casesPerPallet: number;
  pricePerCaseCents: number | null;
  palletPriceCents: number | null;
  reorderCases: number;
  casesOnHand: number;
  sellablePallets: number;
  looseCases: number;
  bottlesOnHand: number;
  websiteListed: boolean;
  belowReorder: boolean;
  orderable: boolean;
};

/** Public shop catalog item: no internal stock levels. */
export type ShopProduct = Pick<
  StockProduct,
  "sku" | "name" | "sizeLabel" | "invoiceLabel" | "bottlesPerCase" | "casesPerPallet" | "pricePerCaseCents" | "palletPriceCents" | "sellablePallets" | "orderable"
>;

export type OrderLine = { sku: string; pallets: number; cases: number; pricePerCaseCents: number; lineTotalCents: number };

export type OrderRecord = {
  id: number;
  publicRef: string;
  status: string;
  deliveryPreference: string;
  paymentMethod: string | null;
  paymentStatus: string;
  totalCents: number;
  dueOn: string | null;
  customerName: string | null;
  customerCompany: string | null;
  customerEmail: string | null;
  invoiceNumber: number | null;
  subcontractorName: string | null;
  shipLine1: string | null;
  shipCity: string | null;
  shipState: string | null;
  shipPostal: string | null;
  lines: OrderLine[];
};

export type CustomerRecord = {
  id: string;
  kind: string;
  leadStatus: string | null;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  attn: string | null;
  source: string | null;
  notes: string | null;
};

export type InvoiceRecord = {
  id: number;
  number: number;
  status: string;
  source: string;
  issueOn: string;
  dueOn: string | null;
  totalCents: number;
  paidCents: number;
  billName: string | null;
  billCompany: string | null;
};

export type ShipmentRecord = {
  id: number;
  series: string;
  vendor: string;
  receivedOn: string | null;
  notes: string | null;
  lines: { sku: string; cases: number }[];
};

export type PurchaseRecord = {
  id: number;
  series: string;
  vendor: string;
  invoicedCents: number;
  paidCents: number;
  creditAppliedCents: number;
  status: string;
  paidOn: string | null;
  buyer: string;
  notes: string | null;
};

export type SubRecord = {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  palletCapacity: number;
  rateCents: number;
  rateUnit: string;
  status: string;
  serviceStates: string[];
  zipPrefixes: string[];
  notes: string | null;
};

export type ThreadRecord = {
  id: number;
  channel: string;
  contactName: string;
  contactHandle: string | null;
  contactPhone: string | null;
  customerId: string | null;
  customerName: string | null;
  status: string;
  lastBody: string;
};

export type ThreadMessage = { id: number; direction: string; body: string; deliveryStatus: string; createdAt: string };

export type TenantSettings = {
  legalName: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  postalCode: string;
  zelleTag: string;
  warehouseName: string;
  warehouseEmail: string;
  opsContactName: string;
  opsNotifyEmail: string;
  nextInvoiceNumber: number;
  slug: string;
  name: string;
};

export type PageInfo = { page: number; limit: number; total: number; totalPages: number };
export type ListQuery = { q?: string; page?: number; limit?: number; sort?: string; dir?: "asc" | "desc"; status?: string };
const emptyPage: PageInfo = { page: 1, limit: 25, total: 0, totalPages: 1 };

type OpsState = {
  products: StockProduct[];
  nextInvoiceNumber: number | null;
  orders: OrderRecord[];
  ordersOpen: number;
  ordersPage: PageInfo;
  customers: CustomerRecord[];
  customersPage: PageInfo;
  leadsPage: PageInfo;
  leads: CustomerRecord[];
  invoices: InvoiceRecord[];
  invoicesPage: PageInfo;
  shipments: ShipmentRecord[];
  shipmentsPage: PageInfo;
  purchases: PurchaseRecord[];
  purchasesPage: PageInfo;
  purchaseSummary: { invoicedCents: number; paidCents: number; outstandingCents: number } | null;
  subcontractors: SubRecord[];
  subcontractorsPage: PageInfo;
  threads: ThreadRecord[];
  threadsPage: PageInfo;
  listing: boolean;
  seen: Record<string, boolean>;
  latest?: Record<string, string>;
  messages: ThreadMessage[];
  settings: { tenant: TenantSettings; team: { id: string; email: string; firstName: string; lastName: string; role: string }[] } | null;
  catalog: { tenantName: string; products: ShopProduct[]; paymentMethods: string[] } | null;
  error: string | null;
  detail: Record<string, unknown> | null;
  saving: boolean;
};

const initialState: OpsState = {
  products: [],
  nextInvoiceNumber: null,
  orders: [],
  ordersOpen: 0,
  ordersPage: emptyPage,
  customers: [],
  customersPage: emptyPage,
  leadsPage: emptyPage,
  leads: [],
  invoices: [],
  invoicesPage: emptyPage,
  shipments: [],
  shipmentsPage: emptyPage,
  purchases: [],
  purchasesPage: emptyPage,
  purchaseSummary: null,
  subcontractors: [],
  subcontractorsPage: emptyPage,
  threads: [],
  threadsPage: emptyPage,
  listing: false,
  seen: {},
  messages: [],
  settings: null,
  catalog: null,
  error: null,
  detail: null,
  saving: false,
};

function fail(error: unknown, rejectWithValue: (value: ApiFailure) => unknown) {
  return rejectWithValue(readApiError(error));
}

export const fetchInventory = createAsyncThunk("ops/inventory", async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/inventory");
    return data as { products: StockProduct[]; nextInvoiceNumber: number };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const receiveStock = createAsyncThunk(
  "ops/receive",
  async (body: { series: string; lines: { sku: string; cases: number }[] }, { rejectWithValue }) => {
    try {
      const { data } = await api.post("/inventory/receive", body);
      return data.products as StockProduct[];
    } catch (error) {
      return fail(error, rejectWithValue);
    }
  },
);

export const countStock = createAsyncThunk(
  "ops/count",
  async (body: { sku: string; countedCases: number }, { rejectWithValue }) => {
    try {
      const { data } = await api.post("/inventory/count", body);
      return data.products as StockProduct[];
    } catch (error) {
      return fail(error, rejectWithValue);
    }
  },
);

export const createProduct = createAsyncThunk("ops/createProduct", async (body: Record<string, unknown>, { rejectWithValue }) => {
  try {
    const { data } = await api.post("/products", body);
    return data.products as StockProduct[];
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const updateProduct = createAsyncThunk(
  "ops/price",
  async (body: { sku: string; pricePerCaseCents?: number | null; reorderCases?: number; websiteListed?: boolean }, { rejectWithValue }) => {
    try {
      const { sku, ...patch } = body;
      const { data } = await api.patch(`/products/${sku}`, patch);
      return data.products as StockProduct[];
    } catch (error) {
      return fail(error, rejectWithValue);
    }
  },
);

function listParams(query?: ListQuery, extra?: Record<string, unknown>) {
  return { params: { ...extra, q: query?.q || undefined, page: query?.page || 1, limit: query?.limit || 25, sort: query?.sort, dir: query?.dir, status: query?.status || undefined } };
}

export const fetchOrders = createAsyncThunk("ops/orders", async (query: ListQuery | undefined = undefined, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/orders", listParams(query));
    return { orders: data.orders as OrderRecord[], page: data.page as PageInfo, open: Number(data.open || 0) };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const createOrder = createAsyncThunk("ops/createOrder", async (body: Record<string, unknown>, { rejectWithValue }) => {
  try {
    const { data } = await api.post("/orders", body);
    return data.order as OrderRecord;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const payOrder = createAsyncThunk(
  "ops/pay",
  async (body: { id: number; paymentMethod: string }, { rejectWithValue }) => {
    try {
      const { data } = await api.post(`/orders/${body.id}/pay`, { paymentMethod: body.paymentMethod });
      return data.order as OrderRecord;
    } catch (error) {
      return fail(error, rejectWithValue);
    }
  },
);

export const cancelOrder = createAsyncThunk("ops/cancel", async (id: number, { rejectWithValue }) => {
  try {
    const { data } = await api.post(`/orders/${id}/cancel`);
    return data.order as OrderRecord;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const advanceOrder = createAsyncThunk(
  "ops/advance",
  async (body: { id: number; status: "picked_up" | "delivered" }, { rejectWithValue }) => {
    try {
      const { data } = await api.post(`/orders/${body.id}/fulfillment`, { status: body.status });
      return data.order as OrderRecord;
    } catch (error) {
      return fail(error, rejectWithValue);
    }
  },
);

export const fetchCustomers = createAsyncThunk("ops/customers", async (input: { kind: "account" | "lead" } & ListQuery, { rejectWithValue }) => {
  try {
    const { kind, ...query } = input;
    const { data } = await api.get("/customers", listParams(query, { kind }));
    return { kind, customers: data.customers as CustomerRecord[], page: data.page as PageInfo };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const saveCustomer = createAsyncThunk("ops/saveCustomer", async (body: Record<string, unknown>, { rejectWithValue }) => {
  try {
    const id = body.id ? String(body.id) : "";
    const { data } = id ? await api.patch(`/customers/${id}`, body) : await api.post("/customers", body);
    return data.customer as CustomerRecord;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const convertLead = createAsyncThunk("ops/convertLead", async (id: string, { rejectWithValue }) => {
  try {
    const { data } = await api.patch(`/customers/${id}`, { kind: "account" });
    return data.customer as CustomerRecord;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchInvoices = createAsyncThunk("ops/invoices", async (query: ListQuery | undefined = undefined, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/invoices", listParams(query));
    return { invoices: data.invoices as InvoiceRecord[], page: data.page as PageInfo };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchShipments = createAsyncThunk("ops/shipments", async (query: ListQuery | undefined = undefined, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/shipments", listParams(query));
    return { shipments: data.shipments as ShipmentRecord[], page: data.page as PageInfo };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchPurchases = createAsyncThunk("ops/purchases", async (query: ListQuery | undefined = undefined, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/purchases", listParams(query));
    return data as { purchases: PurchaseRecord[]; summary: OpsState["purchaseSummary"]; page: PageInfo };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchSubs = createAsyncThunk("ops/subs", async (query: ListQuery | undefined = undefined, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/subcontractors", listParams(query));
    return { subcontractors: data.subcontractors as SubRecord[], page: data.page as PageInfo };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const saveSub = createAsyncThunk("ops/saveSub", async (body: Record<string, unknown>, { rejectWithValue }) => {
  try {
    const id = body.id ? String(body.id) : "";
    const { data } = id ? await api.patch(`/subcontractors/${id}`, body) : await api.post("/subcontractors", body);
    return data.subcontractor as SubRecord;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const savePurchase = createAsyncThunk("ops/savePurchase", async (body: Record<string, unknown>, { rejectWithValue }) => {
  try {
    const id = body.id ? String(body.id) : "";
    if (id) {
      await api.patch(`/purchases/${id}`, body);
      return { id: Number(id) };
    }
    await api.post("/purchases", body);
    return { id: 0 };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchInbox = createAsyncThunk("ops/inbox", async (query: ListQuery | undefined = undefined, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/inbox", listParams(query));
    return { threads: data.threads as ThreadRecord[], page: data.page as PageInfo };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchThread = createAsyncThunk("ops/thread", async (id: number, { rejectWithValue }) => {
  try {
    const { data } = await api.get(`/inbox/${id}`);
    return data.messages as ThreadMessage[];
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const createThread = createAsyncThunk("ops/createThread", async (body: Record<string, unknown>, { rejectWithValue }) => {
  try {
    const { data } = await api.post("/inbox", body);
    return data as { id: number };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const replyThread = createAsyncThunk(
  "ops/reply",
  async (body: { id: number; body: string }, { rejectWithValue }) => {
    try {
      await api.post(`/inbox/${body.id}/messages`, { body: body.body });
      return body;
    } catch (error) {
      return fail(error, rejectWithValue);
    }
  },
);

export const convertThread = createAsyncThunk("ops/convertThread", async (id: number, { rejectWithValue }) => {
  try {
    const { data } = await api.post(`/inbox/${id}/convert`);
    return data.customer as CustomerRecord;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchSettings = createAsyncThunk("ops/settings", async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.get("/settings");
    return data as OpsState["settings"];
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const saveSettings = createAsyncThunk("ops/saveSettings", async (body: Record<string, unknown>, { rejectWithValue }) => {
  try {
    const { data } = await api.patch("/settings", body);
    return data.tenant as TenantSettings;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const addTeammate = createAsyncThunk("ops/team", async (body: Record<string, unknown>, { rejectWithValue }) => {
  try {
    await api.post("/team", body);
    return true;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const fetchCatalog = createAsyncThunk("ops/catalog", async (slug: string, { rejectWithValue }) => {
  try {
    const { data } = await api.get(`/public/${slug}/catalog`);
    return { tenantName: data.tenant.name as string, products: data.products as ShopProduct[], paymentMethods: (data.paymentMethods as string[]) || ["zelle", "check"] };
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

export const checkout = createAsyncThunk("ops/checkout", async (body: { slug: string; payload: Record<string, unknown> }, { rejectWithValue }) => {
  try {
    const { data } = await api.post(`/public/${body.slug}/checkout`, body.payload);
    return data.order as OrderRecord;
  } catch (error) {
    return fail(error, rejectWithValue);
  }
});

const READ_KEYS = new Set(["inventory", "orders", "customers", "invoices", "shipments", "purchases", "subs", "inbox", "thread", "settings", "catalog"]);

function seenKey(action: { type: string; meta?: { arg?: unknown } }) {
  const match = /^ops\/([^/]+)\/(?:pending|fulfilled|rejected)$/.exec(action.type);
  if (!match || !READ_KEYS.has(match[1])) return null;
  if (match[1] === "customers") {
    const arg = action.meta?.arg as { kind?: string } | undefined;
    return arg?.kind === "lead" ? "leads" : "customers";
  }
  return match[1];
}

function rememberFailure(state: OpsState, payload: unknown) {
  const failure = payload as ApiFailure | undefined;
  state.error = failure?.error || "errors.server";
  state.detail = failure?.detail || null;
}

const opsSlice = createSlice({
  name: "ops",
  initialState,
  reducers: {
    clearOpsError(state) {
      state.error = null;
      state.detail = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchInventory.fulfilled, (state, action: { payload: any }) => {
        state.products = action.payload.products;
        state.nextInvoiceNumber = action.payload.nextInvoiceNumber;
      })
      .addCase(receiveStock.fulfilled, (state, action: { payload: any }) => {
        state.products = action.payload;
        state.saving = false;
      })
      .addCase(countStock.fulfilled, (state, action: { payload: any }) => {
        state.products = action.payload;
        state.saving = false;
      })
      .addCase(createProduct.fulfilled, (state, action: { payload: any }) => {
        state.products = action.payload;
        state.saving = false;
      })
      .addCase(updateProduct.fulfilled, (state, action: { payload: any }) => {
        state.products = action.payload;
        state.saving = false;
      })
      .addCase(fetchOrders.fulfilled, (state, action: { payload: any }) => {
        state.orders = action.payload.orders;
        state.ordersPage = action.payload.page;
        state.ordersOpen = action.payload.open;
      })
      .addCase(createOrder.fulfilled, (state, action: { payload: any }) => {
        state.orders = [action.payload, ...state.orders.filter((order) => order.id !== action.payload.id)];
        state.saving = false;
      })
      .addCase(payOrder.fulfilled, (state, action: { payload: any }) => {
        state.orders = state.orders.map((order) => (order.id === action.payload.id ? action.payload : order));
        state.saving = false;
      })
      .addCase(cancelOrder.fulfilled, (state, action: { payload: any }) => {
        state.orders = state.orders.map((order) => (order.id === action.payload.id ? action.payload : order));
      })
      .addCase(advanceOrder.fulfilled, (state, action: { payload: any }) => {
        state.orders = state.orders.map((order) => (order.id === action.payload.id ? action.payload : order));
      })
      .addCase(fetchCustomers.fulfilled, (state, action: { payload: any }) => {
        if (action.payload.kind === "lead") {
          state.leads = action.payload.customers;
          state.leadsPage = action.payload.page;
        } else {
          state.customers = action.payload.customers;
          state.customersPage = action.payload.page;
        }
      })
      .addCase(saveCustomer.fulfilled, (state, action: { payload: any }) => {
        const list = action.payload.kind === "lead" ? "leads" : "customers";
        state[list] = [action.payload, ...state[list].filter((row) => row.id !== action.payload.id)];
        state.saving = false;
      })
      .addCase(convertLead.fulfilled, (state, action: { payload: any }) => {
        state.leads = state.leads.filter((lead) => lead.id !== action.payload.id);
        state.customers = [action.payload, ...state.customers];
      })
      .addCase(fetchInvoices.fulfilled, (state, action: { payload: any }) => {
        state.invoices = action.payload.invoices;
        state.invoicesPage = action.payload.page;
      })
      .addCase(fetchShipments.fulfilled, (state, action: { payload: any }) => {
        state.shipments = action.payload.shipments;
        state.shipmentsPage = action.payload.page;
      })
      .addCase(fetchPurchases.fulfilled, (state, action: { payload: any }) => {
        state.purchases = action.payload.purchases;
        state.purchasesPage = action.payload.page;
        state.purchaseSummary = action.payload.summary;
      })
      .addCase(fetchSubs.fulfilled, (state, action: { payload: any }) => {
        state.subcontractors = action.payload.subcontractors;
        state.subcontractorsPage = action.payload.page;
      })
      .addCase(saveSub.fulfilled, (state, action: { payload: any }) => {
        state.subcontractors = [...state.subcontractors.filter((row) => row.id !== action.payload.id), action.payload].sort((a, b) => a.name.localeCompare(b.name));
        state.saving = false;
      })
      .addCase(fetchInbox.fulfilled, (state, action: { payload: any }) => {
        state.threads = action.payload.threads;
        state.threadsPage = action.payload.page;
      })
      .addCase(fetchThread.fulfilled, (state, action: { payload: any }) => {
        state.messages = action.payload;
      })
      .addCase(replyThread.fulfilled, (state) => {
        state.saving = false;
      })
      .addCase(fetchSettings.fulfilled, (state, action: { payload: any }) => {
        state.settings = action.payload;
      })
      .addCase(saveSettings.fulfilled, (state, action: { payload: any }) => {
        if (state.settings) state.settings.tenant = action.payload;
        state.saving = false;
      })
      .addCase(fetchCatalog.fulfilled, (state, action: { payload: any }) => {
        state.catalog = action.payload;
      })
      .addCase(checkout.fulfilled, (state) => {
        state.saving = false;
      })
      .addMatcher(
        (action) => action.type.startsWith("ops/") && action.type.endsWith("/pending"),
        (state, action) => {
          const key = seenKey(action);
          if (key) {
            state.listing = true;
            if (key === "thread") state.messages = [];
          } else {
            state.saving = true;
            // Only mutations clear errors; a list load must not hide a save error.
            state.error = null;
            state.detail = null;
          }
        },
      )
      .addMatcher(
        (action) => action.type.startsWith("ops/") && action.type.endsWith("/fulfilled"),
        (state, action) => {
          const key = seenKey(action);
          if (key) state.seen[key] = true;
          state.listing = false;
          // A background refresh must not re-enable a Save button that is still waiting.
          if (!key) {
            state.saving = false;
            state.error = null;
            state.detail = null;
          }
        },
      )
      .addMatcher(
        (action) => action.type.startsWith("ops/") && action.type.endsWith("/rejected"),
        (state, action: { type: string; meta?: { arg?: unknown }; payload?: ApiFailure }) => {
          const key = seenKey(action);
          if (key) state.seen[key] = true;
          else state.saving = false;
          state.listing = false;
          rememberFailure(state, action.payload);
        },
      );
  },
});

export const { clearOpsError } = opsSlice.actions;
export default latestOnly(opsSlice.reducer, seenKey);
