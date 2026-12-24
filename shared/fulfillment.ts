export type Sku = "JZ-169" | "JZ-64";

export interface Product {
  sku: Sku;
  name: string;
  size: string;
  bottlesPerCase: number;
  casesPerPallet: number;
}

export const PRODUCTS: Product[] = [
  {
    sku: "JZ-169",
    name: "Original",
    size: "16.9 fl oz (500 mL)",
    bottlesPerCase: 12,
    casesPerPallet: 125,
  },
  {
    sku: "JZ-64",
    name: "Original",
    size: "64 fl oz (1.89 L)",
    bottlesPerCase: 6,
    casesPerPallet: 100,
  },
];

export function productBySku(sku: Sku): Product {
  const product = PRODUCTS.find((p) => p.sku === sku);
  if (!product) throw new Error(`Unknown SKU ${sku}`);
  return product;
}

export function bottlesPerPallet(product: Product) {
  return product.bottlesPerCase * product.casesPerPallet;
}

export function sellablePallets(cases: number, casesPerPallet: number) {
  return Math.floor(cases / casesPerPallet);
}

export function loosCases(cases: number, casesPerPallet: number) {
  return cases % casesPerPallet;
}

export type LedgerType = "receipt" | "order_deduction" | "count_adjustment";

export interface LedgerEntry {
  id: string;
  sku: Sku;
  type: LedgerType;
  /** Signed: receipts and positive adjustments are positive, deductions negative. */
  cases: number;
  reference: string;
  userId: string;
  createdAt: string;
}

export function stockCases(ledger: LedgerEntry[], sku: Sku) {
  return ledger.reduce((sum, entry) => (entry.sku === sku ? sum + entry.cases : sum), 0);
}

export type PaymentMethod = "card" | "ach" | "zelle" | "check";

export interface Customer {
  id: string;
  name: string;
  state: string;
  zip: string;
}

export interface Subcontractor {
  id: string;
  name: string;
  serviceStates: string[];
  serviceZipPrefixes: string[];
  palletCapacity: number;
  ratePerPalletCents: number;
  status: "active" | "paused";
}

export type OrderStatus = "paid" | "assigned" | "picked_up" | "delivered";

export interface OrderLine {
  sku: Sku;
  pallets: number;
  unitPricePerPalletCents: number;
}

export interface Order {
  id: string;
  customerId: string;
  lines: OrderLine[];
  status: OrderStatus;
  paidAt: string;
  totalCents: number;
}

export interface Invoice {
  number: number;
  orderId: string;
  customerId: string;
  amountCents: number;
  issuedAt: string;
}

export interface Payment {
  id: string;
  invoiceNumber: number;
  method: PaymentMethod;
  amountCents: number;
  receivedAt: string;
}

export interface Assignment {
  id: string;
  orderId: string;
  subcontractorId: string;
  status: Extract<OrderStatus, "assigned" | "picked_up" | "delivered">;
  updatedAt: string;
}

export type NotificationChannel = "email" | "sms" | "warehouse";

export interface Notification {
  id: string;
  channel: NotificationChannel;
  recipient: string;
  template: "order_confirmed" | "pick_order" | "dispatch_needed";
  orderId: string;
  sentAt: string;
}

export interface ShipmentReceived {
  id: string;
  magnumSeries: string;
  sku: Sku;
  cases: number;
  receivedAt: string;
}

export interface FulfillmentState {
  ledger: LedgerEntry[];
  customers: Customer[];
  subcontractors: Subcontractor[];
  orders: Order[];
  invoices: Invoice[];
  payments: Payment[];
  assignments: Assignment[];
  notifications: Notification[];
  shipmentsReceived: ShipmentReceived[];
  lastInvoiceNumber: number;
  processedEventIds: string[];
}

export class FulfillmentError extends Error {}

export interface OrderPaidEvent {
  eventId: string;
  orderId: string;
  customerId: string;
  method: PaymentMethod;
  lines: OrderLine[];
}

export function palletsOnHand(state: FulfillmentState, sku: Sku) {
  const product = productBySku(sku);
  return sellablePallets(stockCases(state.ledger, sku), product.casesPerPallet);
}

export function handleOrderPaid(
  state: FulfillmentState,
  event: OrderPaidEvent,
  now: Date = new Date(),
): FulfillmentState {
  if (state.processedEventIds.includes(event.eventId)) return state;
  if (state.orders.some((order) => order.id === event.orderId)) return state;

  const customer = state.customers.find((c) => c.id === event.customerId);
  if (!customer) throw new FulfillmentError(`Unknown customer ${event.customerId}`);
  if (event.lines.length === 0) throw new FulfillmentError("Order has no lines");

  for (const line of event.lines) {
    if (!Number.isInteger(line.pallets) || line.pallets <= 0) {
      throw new FulfillmentError(`Pallet quantity for ${line.sku} must be a positive whole number`);
    }
    const available = palletsOnHand(state, line.sku);
    if (available < line.pallets) {
      throw new FulfillmentError(
        `Only ${available} sellable pallets of ${line.sku} on hand, ${line.pallets} requested`,
      );
    }
  }

  const timestamp = now.toISOString();
  const totalCents = event.lines.reduce(
    (sum, line) => sum + line.pallets * line.unitPricePerPalletCents,
    0,
  );
  const invoiceNumber = state.lastInvoiceNumber + 1;
  const totalPallets = event.lines.reduce((sum, line) => sum + line.pallets, 0);
  const subcontractor = pickSubcontractor(state.subcontractors, customer, totalPallets);

  const deductions: LedgerEntry[] = event.lines.map((line, index) => ({
    id: `${event.eventId}:deduct:${index}`,
    sku: line.sku,
    type: "order_deduction",
    cases: -line.pallets * productBySku(line.sku).casesPerPallet,
    reference: event.orderId,
    userId: "system",
    createdAt: timestamp,
  }));

  const notifications: Notification[] = [
    {
      id: `${event.eventId}:notify:customer`,
      channel: "email",
      recipient: customer.name,
      template: "order_confirmed",
      orderId: event.orderId,
      sentAt: timestamp,
    },
    {
      id: `${event.eventId}:notify:warehouse`,
      channel: "warehouse",
      recipient: "Warehouse",
      template: subcontractor ? "pick_order" : "dispatch_needed",
      orderId: event.orderId,
      sentAt: timestamp,
    },
  ];

  return {
    ...state,
    ledger: [...state.ledger, ...deductions],
    orders: [
      ...state.orders,
      {
        id: event.orderId,
        customerId: event.customerId,
        lines: event.lines,
        status: subcontractor ? "assigned" : "paid",
        paidAt: timestamp,
        totalCents,
      },
    ],
    invoices: [
      ...state.invoices,
      {
        number: invoiceNumber,
        orderId: event.orderId,
        customerId: event.customerId,
        amountCents: totalCents,
        issuedAt: timestamp,
      },
    ],
    payments: [
      ...state.payments,
      {
        id: `${event.eventId}:payment`,
        invoiceNumber,
        method: event.method,
        amountCents: totalCents,
        receivedAt: timestamp,
      },
    ],
    assignments: subcontractor
      ? [
          ...state.assignments,
          {
            id: `${event.eventId}:assignment`,
            orderId: event.orderId,
            subcontractorId: subcontractor.id,
            status: "assigned",
            updatedAt: timestamp,
          },
        ]
      : state.assignments,
    notifications: [...state.notifications, ...notifications],
    lastInvoiceNumber: invoiceNumber,
    processedEventIds: [...state.processedEventIds, event.eventId],
  };
}

export function pickSubcontractor(
  subcontractors: Subcontractor[],
  customer: Customer,
  pallets: number,
): Subcontractor | undefined {
  return subcontractors
    .filter(
      (s) =>
        s.status === "active" &&
        s.palletCapacity >= pallets &&
        (s.serviceStates.includes(customer.state) ||
          s.serviceZipPrefixes.some((prefix) => customer.zip.startsWith(prefix))),
    )
    .sort((a, b) => a.ratePerPalletCents - b.ratePerPalletCents)[0];
}

const ASSIGNMENT_NEXT: Record<Assignment["status"], Assignment["status"] | null> = {
  assigned: "picked_up",
  picked_up: "delivered",
  delivered: null,
};

export function advanceAssignment(
  state: FulfillmentState,
  assignmentId: string,
  now: Date = new Date(),
): FulfillmentState {
  const assignment = state.assignments.find((a) => a.id === assignmentId);
  if (!assignment) throw new FulfillmentError(`Unknown assignment ${assignmentId}`);
  const next = ASSIGNMENT_NEXT[assignment.status];
  if (!next) return state;
  const timestamp = now.toISOString();
  return {
    ...state,
    assignments: state.assignments.map((a) =>
      a.id === assignmentId ? { ...a, status: next, updatedAt: timestamp } : a,
    ),
    orders: state.orders.map((o) =>
      o.id === assignment.orderId ? { ...o, status: next } : o,
    ),
  };
}

export function receiveShipment(
  state: FulfillmentState,
  shipment: { id: string; magnumSeries: string; sku: Sku; cases: number },
  now: Date = new Date(),
): FulfillmentState {
  if (state.shipmentsReceived.some((s) => s.id === shipment.id)) return state;
  if (!Number.isInteger(shipment.cases) || shipment.cases <= 0) {
    throw new FulfillmentError("Shipment cases must be a positive whole number");
  }
  const timestamp = now.toISOString();
  return {
    ...state,
    ledger: [
      ...state.ledger,
      {
        id: `${shipment.id}:receipt`,
        sku: shipment.sku,
        type: "receipt",
        cases: shipment.cases,
        reference: shipment.magnumSeries,
        userId: "warehouse",
        createdAt: timestamp,
      },
    ],
    shipmentsReceived: [
      ...state.shipmentsReceived,
      {
        id: shipment.id,
        magnumSeries: shipment.magnumSeries,
        sku: shipment.sku,
        cases: shipment.cases,
        receivedAt: timestamp,
      },
    ],
  };
}

export function createSeedState(now: Date = new Date()): FulfillmentState {
  const empty: FulfillmentState = {
    ledger: [],
    customers: [
      { id: "cus_harbor", name: "Harbor Grocers", state: "CA", zip: "90802" },
      { id: "cus_sunrise", name: "Sunrise Cafe Group", state: "AZ", zip: "85004" },
      { id: "cus_northwest", name: "Pacific Northwest Eats", state: "OR", zip: "97209" },
    ],
    subcontractors: [
      {
        id: "sub_socal",
        name: "SoCal Freight Co.",
        serviceStates: ["CA", "AZ"],
        serviceZipPrefixes: ["906", "907"],
        palletCapacity: 4,
        ratePerPalletCents: 18500,
        status: "active",
      },
      {
        id: "sub_pacific",
        name: "Pacific Haul",
        serviceStates: ["OR", "WA"],
        serviceZipPrefixes: [],
        palletCapacity: 6,
        ratePerPalletCents: 24000,
        status: "active",
      },
    ],
    orders: [],
    invoices: [],
    payments: [],
    assignments: [],
    notifications: [],
    shipmentsReceived: [],
    lastInvoiceNumber: 1000,
    processedEventIds: [],
  };

  const shipments: { id: string; magnumSeries: string; sku: Sku; cases: number }[] = [
    { id: "MAG-0412", magnumSeries: "Magnum-0412", sku: "JZ-169", cases: 1260 },
    { id: "MAG-0413", magnumSeries: "Magnum-0413", sku: "JZ-64", cases: 540 },
  ];
  return shipments.reduce<FulfillmentState>(
    (state, shipment) => receiveShipment(state, shipment, now),
    empty,
  );
}
