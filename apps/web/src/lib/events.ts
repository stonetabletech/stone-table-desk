/**
 * Tiny typed event bus. Features publish domain events ("invoice.issued", "session.stopped"...)
 * so future automations (auto-WhatsApp, reminders, accounting exports) can subscribe without
 * touching the code that raises them.
 */
type Handler<T> = (payload: T) => void;

export interface AppEvents {
  'entity.saved': { table: string; id: string };
  'sync.status': { state: 'idle' | 'syncing' | 'error' | 'offline' | 'disabled'; message?: string; at?: string };
  'toast': { message: string; tone?: 'info' | 'success' | 'error'; action?: { label: string; run: () => void } };
  'session.started': { sessionId: string; clientId: string };
  'session.stopped': { sessionId: string; clientId: string; jobId: string };
  'invoice.issued': { invoiceId: string; clientId: string };
  'payment.recorded': { paymentId: string; clientId: string; invoiceId?: string | null };
  'appointment.saved': { appointmentId: string };
  'google.status': { connected: boolean; needsReconnect?: boolean; email?: string };
}

const handlers = new Map<keyof AppEvents, Set<Handler<unknown>>>();

export function on<K extends keyof AppEvents>(event: K, handler: Handler<AppEvents[K]>): () => void {
  let set = handlers.get(event);
  if (!set) handlers.set(event, (set = new Set()));
  set.add(handler as Handler<unknown>);
  return () => set!.delete(handler as Handler<unknown>);
}

export function emit<K extends keyof AppEvents>(event: K, payload: AppEvents[K]): void {
  handlers.get(event)?.forEach((h) => {
    try {
      h(payload);
    } catch (e) {
      console.error(`event handler for ${event} failed`, e);
    }
  });
}

export function toast(message: string, tone: AppEvents['toast']['tone'] = 'info', action?: AppEvents['toast']['action']): void {
  emit('toast', { message, tone, action });
}
