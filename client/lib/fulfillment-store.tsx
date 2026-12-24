import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  advanceAssignment,
  createSeedState,
  FulfillmentState,
  handleOrderPaid,
  OrderPaidEvent,
  palletsOnHand,
  PRODUCTS,
  receiveShipment,
  Sku,
} from "@shared/fulfillment";

export interface FanOutRun {
  id: number;
  orderId: string;
  invoiceNumber: number;
  customerName: string;
  sku: Sku;
  pallets: number;
  cases: number;
  amountCents: number;
  subcontractorName: string | null;
}

interface FulfillmentStore {
  state: FulfillmentState;
  payOrder: (event: OrderPaidEvent) => FulfillmentState;
  simulatePaidOrder: () => FanOutRun | null;
  advance: (assignmentId: string) => void;
  receive: (shipment: { sku: Sku; cases: number; magnumSeries: string }) => void;
}

const FulfillmentContext = createContext<FulfillmentStore | null>(null);

let runCounter = 0;
let eventCounter = 0;

export function FulfillmentProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<FulfillmentState>(() => createSeedState());
  const stateRef = useRef(state);

  const commit = useCallback((next: FulfillmentState) => {
    stateRef.current = next;
    setState(next);
    return next;
  }, []);

  const payOrder = useCallback(
    (event: OrderPaidEvent) => commit(handleOrderPaid(stateRef.current, event)),
    [commit],
  );

  const simulatePaidOrder = useCallback((): FanOutRun | null => {
    const current = stateRef.current;
    const sellable = PRODUCTS.filter((p) => palletsOnHand(current, p.sku) > 0);
    if (sellable.length === 0) return null;

    const product = sellable[Math.floor(Math.random() * sellable.length)];
    const onHand = palletsOnHand(current, product.sku);
    const pallets = Math.min(onHand, 1 + Math.floor(Math.random() * 2));
    const customer =
      current.customers[Math.floor(Math.random() * current.customers.length)];
    eventCounter += 1;
    const orderId = `ORD-${String(2000 + current.orders.length + 1)}`;

    const next = handleOrderPaid(current, {
      eventId: `evt_sim_${eventCounter}`,
      orderId,
      customerId: customer.id,
      method: ["card", "ach", "zelle", "check"][eventCounter % 4] as OrderPaidEvent["method"],
      lines: [{ sku: product.sku, pallets, unitPricePerPalletCents: 95000 }],
    });
    commit(next);

    const invoice = next.invoices[next.invoices.length - 1];
    const assignment = next.assignments.find((a) => a.orderId === orderId);
    const subcontractor = assignment
      ? next.subcontractors.find((s) => s.id === assignment.subcontractorId)
      : null;

    runCounter += 1;
    return {
      id: runCounter,
      orderId,
      invoiceNumber: invoice.number,
      customerName: customer.name,
      sku: product.sku,
      pallets,
      cases: pallets * product.casesPerPallet,
      amountCents: invoice.amountCents,
      subcontractorName: subcontractor?.name ?? null,
    };
  }, [commit]);

  const advance = useCallback(
    (assignmentId: string) => commit(advanceAssignment(stateRef.current, assignmentId)),
    [commit],
  );

  const receive = useCallback(
    ({ sku, cases, magnumSeries }: { sku: Sku; cases: number; magnumSeries: string }) => {
      const id = `${magnumSeries}-${stateRef.current.shipmentsReceived.length + 1}`;
      commit(receiveShipment(stateRef.current, { id, magnumSeries, sku, cases }));
    },
    [commit],
  );

  const value = useMemo(
    () => ({ state, payOrder, simulatePaidOrder, advance, receive }),
    [state, payOrder, simulatePaidOrder, advance, receive],
  );

  return (
    <FulfillmentContext.Provider value={value}>{children}</FulfillmentContext.Provider>
  );
}

export function useFulfillment() {
  const ctx = useContext(FulfillmentContext);
  if (!ctx) throw new Error("useFulfillment must be used inside FulfillmentProvider");
  return ctx;
}
